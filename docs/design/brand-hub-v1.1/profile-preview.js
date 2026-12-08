(() => {
  const H=window.Hub, h=H.h, path='/brand/settings/preview', api='/api/admin/profile-preview';
  const sectionKeys={
    'Price & Promotion':['price_preference','price_sensitivity','coupon_engagement'],
    'Shopping Behavior':['shopping_list_interest','purchase_intent','replenishment_cycle','purchase_history','subscription_interest'],
    'Household Profile':['household_size','active_time','engagement_level'],
    'Content Interests':['content_interest','recipe_interest'],
  };
  let handoff, active;
  H.openProfilePreview=values=>{handoff={...values,channel:H.channel()}; H.go(path);};
  const field=(name,input)=>'<label class="field"><span>'+h(name)+'</span>'+input.replace(/^<(select|input)\b/,'<$1 aria-label="'+h(name)+'"')+'</label>';
  const option=(id,label,selected)=>'<option value="'+h(id)+'"'+(id===selected?' selected':'')+'>'+h(label)+'</option>';
  const button=(name,action,{attrs,...options}={})=>H.button(name,'',{...options,attrs:{'data-pp':action,...attrs}});
  const spinner='<span class="ui-spinner" aria-hidden="true"></span>';
  const disclosure=(label,content)=>'<details class="pp-disclosure"><summary><span>'+h(label)+'</span>'+H.icon('chevron-down',16)+
    '</summary><div class="pp-disclosure-body">'+content+'</div></details>';
  H.page(path,()=>H.head({crumb:'Settings',title:'Preview',desc:'Preview the For You experience for a simulated cardholder.'})+
    '<div class="pp-workspace"><div class="pp-layout" data-preview-root><section class="panel pp-profile" aria-labelledby="pp-profile-title">'+
    '<header class="panel-head"><h2 id="pp-profile-title">Cardholder profile</h2></header><div class="panel-body">'+
    '<div class="pp-form-section">'+
    field('Preview channel','<select data-pp="channel">'+option('dtc','DTC',H.channel())+option('amazon','Amazon',H.channel())+'</select>')+
    '<div data-pp-box></div></div><section class="pp-form-section" aria-labelledby="pp-tags-title"><div><h3 id="pp-tags-title">Profile tags</h3>'+
    '<p class="small muted">Tags you leave unset are treated as unknown.</p></div><div class="pp-tags" data-pp-tags></div></section>'+
    '<div class="pp-form-section"><div class="pp-control-group">'+field('Preview time','<input type="datetime-local" data-pp="at" aria-describedby="pp-time-help">')+
    '<small class="muted" id="pp-time-help">'+h(Intl.DateTimeFormat().resolvedOptions().timeZone)+' · Leave blank to use the current time.</small></div>'+
    '<div class="pp-control-group" data-pp-drafts></div><div data-pp-draft-guide hidden></div></div>'+
    '<div class="ui-notice error" data-pp-options-error role="status" hidden></div></div></section>'+
    '<section class="panel pp-result" aria-labelledby="pp-result-title"><header class="panel-head"><h2 id="pp-result-title">Consumer For You</h2>'+
    '<div class="tabs pp-modes" role="group" aria-label="Preview version">'+
    '<button type="button" class="tab active" data-pp="published" aria-pressed="true">Published</button>'+
    '<button type="button" class="tab" data-pp="with-draft" aria-pressed="false" disabled>With draft</button></div></header>'+
    '<div class="pp-result-body"><div class="pp-stage"><div class="pp-phone"><iframe title="Consumer For You" sandbox="allow-scripts allow-same-origin" referrerpolicy="origin"></iframe>'+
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
    const state={channel,box:'',facts:{},previous:null,tags:[],adding:false,at:'',draft:incoming?.draft||null,
      appearance:incoming?.appearance,mode:incoming?'draft':'published',catalog:null,scene:null,ready:false,index:0,serial:0};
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
    let controller, expiry, handshake, currentSession, example, catalogPending=false, displayRevision=0;
    let focusMore=H.ctx.query.get('section')==='more';
    const lifetime=new AbortController();
    const live=()=>root.isConnected&&!lifetime.signal.aborted;
    active={root,dispose(){controller?.abort();lifetime.abort();clearTimeout(expiry);clearTimeout(handshake);}};
    function showCover(message,{retry=false,loading=false}={}){
      cover.hidden=false;
      cover.innerHTML=(loading?spinner:'')+'<span>'+h(message)+'</span>'+(retry?button('Retry','retry',{size:'sm'}):'');
    }
    function catalogControls() {
      const {catalog,box,draft}=state;
      get('box').innerHTML=field('Batch','<select data-pp="box"'+(!catalog?' disabled':'')+'>'+option('','Unspecified',box)+
        (catalog?.batches||[]).map(b=>option(b.id,b.label,box)).join('')+'</select>');
      const selected=draft?.snapshot?'editor':draft?.id||'';
      const hasDrafts=Boolean(incoming?.draft||catalog?.drafts?.length);
      const draftPlaceholder=catalog&&!hasDrafts?'No saved drafts':'Select a draft';
      get('drafts').innerHTML=field('Banner draft','<select data-pp="draft"'+(!catalog||incoming?.appearance||!hasDrafts?' disabled':'')+'>'+option('',draftPlaceholder,selected)+
        (incoming?.draft?option('editor',(incoming.name||'Banner')+' · Editor snapshot',selected):'')+
        (catalog?.drafts||[]).map(d=>option(d.id,d.name,selected)).join('')+'</select>')+
        (incoming?.appearance?'<small class="muted">Brand identity · Editor snapshot</small>':
          draft?'<small class="muted">'+h(draft.snapshot?'Current editor snapshot':('Saved '+new Date(catalog?.drafts.find(d=>d.id===draft.id)?.updated_at||Date.now()).toLocaleString()))+'</small>':'');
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
        return '<div class="pp-tag">'+picker+button('Remove '+f.label,'remove',{iconOnly:true,icon:'close',size:'sm',attrs:{'data-key':key}})+'</div>';
      });
      const available=filters.filter(f=>!state.tags.includes(f.key));
      if(state.adding){
        const groups=new Map();
        for(const f of available){
          const category=f.category||Object.keys(sectionKeys).find(k=>sectionKeys[k].includes(f.key))||'Other';
          if(!groups.has(category))groups.set(category,[]);
          groups.get(category).push(option(f.key,f.label));
        }
        rows.push(field('Profile tag','<select data-pp="add-key">'+option('','Choose a tag','')+
          [...groups].map(([k,opts])=>'<optgroup label="'+h(k)+'">'+opts.join('')+'</optgroup>').join('')+'</select>'));
      }else rows.push(button('Add profile tag','add',{icon:'plus',size:'sm',attrs:{disabled:!available.length}}));
      get('tags').innerHTML=rows.join('');
    }
    function modes(){
      const published=root.querySelector('[data-pp="published"]'), draft=root.querySelector('[data-pp="with-draft"]');
      draft.disabled=!state.draft&&!state.appearance;
      published.classList.toggle('active',state.mode==='published');
      published.setAttribute('aria-pressed',state.mode==='published');
      draft.classList.toggle('active',state.mode==='draft');
      draft.setAttribute('aria-pressed',state.mode==='draft');
    }
    const key=r=>r.campaignId+'/'+(r.groupId||'');
    function draftGuide(){
      const record=state.draft?.snapshot||state.catalog?.drafts.find(d=>d.id===state.draft?.id);
      if(!record||state.mode!=='draft')return '';
      const groups=record.audienceGroups||record.groups||[], starts=new Date(record.startsAt);
      let html='';
      if(Number.isFinite(starts.getTime()))html+='<p class="small muted">Starts '+h(starts.toLocaleString())+'</p>'+button('Use start time','start-time',{size:'sm'});
      for(const [index,g] of groups.entries())html+=button('Use example for '+g.name,'example',{size:'sm',attrs:{'data-group':index}});
      return disclosure('Try this draft’s audience',html+'<div data-pp-example hidden></div>');
    }
    function draftRecord(){return state.draft?.snapshot||state.catalog?.drafts.find(d=>d.id===state.draft?.id);}
    function groupExample(g) {
      const catalog=state.catalog;
      if(!catalog)return {issue:'Profile options are still loading.'};
      const label=key=>catalog.filters.find(f=>f.key===key)?.label||key;
      const explain=rules=>rules.map(c=>c.map(r=>label(r.filter)+' '+r.operator+' '+r.values.join(', ')).join(' AND ')).join(' OR ');
      if(g.type!=='custom'||g.exclusions?.length)return {issue:'Set the profile manually. Exclusions: '+explain(g.exclusions||[])};
      const box=g.cardScope==='batches'?catalog.batches.find(b=>g.batchIds.includes(b.id)):catalog.batches.find(b=>b.id===state.box);
      if(g.cardScope==='batches'&&!box)return {issue:'This Audience needs an available Batch.'};
      for(const clause of g.filters?.length?g.filters:[[]]){
        const facts={};let ok=true;
        for(const r of clause){
          const f=catalog.filters.find(f=>f.key===r.filter);
          if(!f||!['all','any','is','contains'].includes(r.operator)){ok=false;break;}
          const chosen=r.operator==='all'?r.values:r.values.slice(0,1);
          const values=[...new Set([...(facts[r.filter]||[]),...chosen])];
          if(!chosen.length||(!f.multiple&&values.length!==1)||values.some(v=>!f.options.some(o=>o.value===v))){ok=false;break;}
          facts[r.filter]=values;
        }
        if(ok)return {box:box?.id||'',facts,description:'Batch · '+(box?.label||'Unspecified')+'; '+
          (Object.entries(facts).map(([k,v])=>label(k)+' · '+v.map(value=>catalog.filters.find(f=>f.key===k)?.options.find(o=>o.value===value)?.label||value).join(', ')).join('; ')||'All tags unknown')+'. Other tags will be cleared.'};
      }
      return {issue:'Set the profile manually: '+explain(g.filters||[])};
    }
    function matchBasis(row){
      const record=row.draft?draftRecord():null;
      const groups=row.draft?(record?.groups||record?.audienceGroups):state.catalog?.publishedGroups[row.campaignId];
      const group=groups?.find(g=>g.id===row.groupId);
      if(!group)return '';
      const catalog=state.catalog;
      const rules=clauses=>clauses.map(c=>c.map(r=>{
        const f=catalog?.filters.find(f=>f.key===r.filter);
        return (f?.label||r.filter)+' '+r.operator+' '+r.values.map(v=>f?.options.find(o=>o.value===v)?.label||v).join(', ');
      }).join(' AND ')).join(' OR ');
      return [group.cardScope==='batches'?'Batch · '+(catalog?.batches.find(b=>b.id===state.box)?.label||'unspecified'):'All channel cards',
        group.filters?.length?rules(group.filters):'',group.exclusions?.length?'Excludes · '+rules(group.exclusions):''].filter(Boolean).join(' · ');
    }
    function delivery(view) {
      const rows=view?.placements||[],sections=[];
      if(state.mode==='draft'&&state.scene.draftIssue)sections.push('<p class="ui-notice error" role="alert">'+h(state.scene.draftIssue)+'</p>');
      if(state.mode==='draft'&&state.scene.projected){
        const base=state.scene.published, before=base.placements.filter(r=>r.position<=5), after=rows.filter(r=>r.position<=5);
        const changes=[];
        for(const r of after){const prev=before.find(x=>key(x)===key(r));
          if(!prev)changes.push('Added · '+(r.audience||r.campaign));
          else if(prev.position!==r.position)changes.push('Moved '+prev.position+' → '+r.position+' · '+(r.audience||r.campaign));
          if(prev&&JSON.stringify(base.home.banners[prev.position-1])!==JSON.stringify(view.home.banners[r.position-1]))changes.push('Content changed · '+(r.audience||r.campaign));}
        for(const r of before)if(!after.some(x=>key(x)===key(r)))changes.push('Removed · '+(r.audience||r.campaign));
        sections.push('<section class="pp-delivery-section"><h3>Draft comparison</h3><p class="small muted">'+
          h(changes.join(' · ')||'The first five positions are unchanged.')+'</p></section>');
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
      const guide=get('draft-guide'), guideContent=draftGuide();
      guide.hidden=!guideContent;
      guide.innerHTML=guideContent;
    }
    function paint(){
      if(!live()||!state.scene)return;
      const draft=state.mode==='draft', view=draft&&state.draft?state.scene.projected:state.scene.published;
      modes();delivery(view);
      if(!view){showCover(state.scene.draftIssue||'Draft unavailable.');return;}
      if(!state.ready)return;
      currentSession=state.scene.session+'/'+state.mode+'/'+(++displayRevision);
      frame.contentWindow.postMessage({type:'hommio-for-you-show',session:currentSession,expiresAt:state.scene.expiresAt,
        ...(focusMore?{section:'more'}:{}),
        home:view.home,index:state.index,appearance:draft&&state.appearance?{name:state.appearance.name,logoUrl:state.appearance.logo,wordmarkUrl:state.appearance.wordmark,websiteUrl:state.appearance.website,primaryColor:state.appearance.primaryColor,secondaryColor:state.appearance.secondaryColor}:undefined},origin);
    }
    async function refresh(){
      const serial=++state.serial;
      controller?.abort();controller=new AbortController();clearTimeout(expiry);
      state.scene=null;state.index=0;currentSession=null;delete root.dataset.readyChannel;
      modes();get('delivery').textContent='';get('draft-guide').hidden=true;
      if(!origin){showCover('Set the consumer application origin to open For You.');return;}
      showCover('Loading For You…',{loading:true});
      try{
        const simple=!state.box&&!state.draft&&!Object.keys(state.facts).length&&!state.at&&!state.previous;
        const result=simple?await read(api+'?view=published&channel='+channel,null,controller.signal):
          await read(api,{channel,box:state.box||null,facts:state.facts,at:state.at?new Date(state.at).toISOString():null,draft:state.draft,...(state.previous&&{previous:state.previous})},controller.signal);
        if(serial!==state.serial||!live())return;
        state.scene=result;paint();if(!state.ready||result.draftIssue)options();
        expiry=setTimeout(()=>{if(live()){
          state.scene=null;currentSession=null;get('delivery').textContent='';get('draft-guide').hidden=true;
          showCover('Preview expired.',{retry:true});
        }},Math.max(0,result.expiresAt-Date.now()));
      }catch(e){if(serial===state.serial&&live()){showCover(e.message,{retry:true});options();}}
    }
    async function options(){
      if(catalogPending||state.catalog||!live())return;
      catalogPending=true;
      try{state.catalog=await read(api+'/options?channel='+channel,null,lifetime.signal);
        if(live()){get('options-error').hidden=true;catalogControls();if(state.scene)delivery(state.mode==='draft'&&state.draft?state.scene.projected:state.scene.published);}}
      catch(e){if(live()){
        const notice=get('options-error');
        notice.innerHTML='<p>'+h(e.message)+'</p>'+button('Retry options','options',{size:'sm'});
        notice.hidden=false;
      }}
      finally{catalogPending=false;}
    }
    window.addEventListener('message',e=>{
      if(!live()||e.source!==frame.contentWindow||e.origin!==origin)return;
      if(e.data?.type==='hommio-for-you-ready'){state.ready=true;clearTimeout(handshake);paint();}
      if(e.data?.type==='hommio-for-you-painted'&&currentSession&&e.data.session===currentSession){
        focusMore=false;cover.hidden=true;root.dataset.readyChannel=channel;options();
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
      const input=e.target,action=input.dataset.pp,fact=input.dataset.fact;
      if(action==='channel'){H.switchChannel(input.value);return;}
      if(action==='add-key'){if(input.value)state.tags.push(input.value);state.adding=false;tags();
        if(input.value==='klaviyo_segment'){state.facts.klaviyo_segment=[];refresh();}return;}
      if(action==='box')state.box=input.value;
      else if(action==='draft'){state.draft=input.value==='editor'?incoming.draft:input.value?{id:input.value}:null;state.mode=state.draft?'draft':'published';catalogControls();}
      else if(action==='at'){state.at=input.value;if(state.previous&&Date.parse(state.previous.at)>(state.at?Date.parse(state.at):Date.now()))state.previous=null;}
      else if(fact){
        const values=input.type==='checkbox'?[...root.querySelectorAll('input[data-fact]:checked')].filter(i=>i.dataset.fact===fact).map(i=>i.value):[input.value].filter(Boolean);
        if(values.length||fact==='klaviyo_segment')state.facts[fact]=values;else delete state.facts[fact];
      }else return;
      refresh();
    });
    root.addEventListener('click',e=>{
      const el=e.target.closest('button[data-pp]');if(!el)return;
      switch(el.dataset.pp){
        case 'history':{
          const raw=root.querySelector('[data-history-at]'),when=raw.value&&new Date(raw.value);
          raw.setCustomValidity(!when||!Number.isFinite(when.getTime())||when.getTime()>(state.at?Date.parse(state.at):Date.now())?'Choose a time on or before the preview time.':'');
          if(!raw.reportValidity())return;
          state.previous={surveyId:root.querySelector('[data-history-survey]').value,at:when.toISOString()};refresh();return;
        }
        case 'clear-history':state.previous=null;refresh();return;
        case 'add':state.adding=true;tags();get('tags').querySelector('[data-pp="add-key"]').focus();return;
        case 'remove':
          state.tags=state.tags.filter(k=>k!==el.dataset.key);delete state.facts[el.dataset.key];tags();
          get('tags').querySelector('button[data-pp]:not(:disabled)')?.focus({preventScroll:true});refresh();return;
        case 'options':options();return;
        case 'retry':if(!state.ready)loadFrame();refresh();return;
        case 'published':case 'with-draft':state.mode=el.dataset.pp==='published'?'published':'draft';state.index=0;paint();return;
        case 'start-time':{
          const t=new Date(draftRecord()?.startsAt);
          if(!Number.isFinite(t.getTime()))return;
          // The input displays local time. Round up so fractional start times are inside the schedule.
          t.setTime(Math.ceil(t.getTime()/60000)*60000);
          state.at=new Date(t.getTime()-t.getTimezoneOffset()*60000).toISOString().slice(0,16);
          root.querySelector('[data-pp="at"]').value=state.at;refresh();return;
        }
        case 'example':{
          const record=draftRecord(),group=(record?.audienceGroups||record?.groups||[])[Number(el.dataset.group)];
          if(!group)return;
          example=groupExample(group);
          const result=get('example');
          result.innerHTML='<p class="small muted">'+h(example.issue||example.description)+'</p>'+
            (example.issue?'':button('Apply example profile','apply-example',{size:'sm'}));
          result.hidden=false;return;
        }
        case 'apply-example':
          if(!example||example.issue)return;
          state.box=example.box;state.facts=example.facts;state.tags=Object.keys(example.facts);example=null;catalogControls();refresh();return;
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
