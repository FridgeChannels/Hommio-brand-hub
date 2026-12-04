(() => {
  'use strict';
  const H = window.Hub;
  const { h } = H;

  const labels = {is:'Is',is_not:'Is not',any:'Is any of',all:'Is all of',none:'Is none of',
    contains:'Contains',not_contains:'Does not contain'};
  const standardFilters = [
    ['Product Preferences',[
      ['product_category','Product Category','multi'],
      ['specific_product','Specific Product','multi'],
      ['flavor_preference','Flavor Preference','multi'],
      ['product_attributes','Product Attributes','multi'],
      ['consumption_occasion','Consumption Occasion','multi'],
      ['product_pairing_interest','Product Pairing Interest','multi'],
    ]],
    ['Shopping Behavior',[
      ['shopping_list_interest','Shopping List Interest','multi'],
      ['purchase_intent','Purchase Intent','single'],
      ['replenishment_cycle','Replenishment Cycle','single'],
      ['purchase_history','Purchase History','single'],
      ['subscription_interest','Subscription Interest','single'],
      ['purchase_channel','Purchase Channel','single'],
    ]],
    ['Price & Promotion',[
      ['price_preference','Price Preference','single'],
      ['price_sensitivity','Price Sensitivity','single'],
      ['coupon_engagement','Coupon Engagement','single'],
    ]],
    ['Household Profile',[
      ['household_size','Household Size','single'],
      ['active_time','Tap Time Preference','multi'],
      ['engagement_level','Engagement Level','single'],
    ]],
    ['Content Interests',[
      ['content_interest','Content Interest','multi'],
      ['recipe_interest','Recipe Interest','multi'],
    ]],
  ];
  const operatorsByType={single:['is','is_not'],multi:['any','all','none']};
  const legacyOperators=new Set(['contains','not_contains']);
  const count = value => value==null?'—':Number(value).toLocaleString('en-US');
  const stamp = value => value?new Intl.DateTimeFormat('en-US',{dateStyle:'medium',timeStyle:'short',timeZone:'UTC'}).format(new Date(value))+' UTC':'—';
  const emptyRule = () => ({filter:'',operator:'',values:[]});
  const groupsOf = c => c.audienceGroups||[];
  const valueLabel = (id,value) => id==='purchase_history'&&value==='First-time'?'First-time Buyer':value;
  const knownValue = (filter,value) => filter.values.some(available=>available.toLowerCase()===value.trim().toLowerCase());
  const audienceName = (group,index) => group.name.trim()||'Audience '+(index+1);
  const newGroup = groups => ({
    id:crypto.randomUUID(),type:'custom',filters:[[emptyRule()]],exclusions:[],
    name:'Audience '+(1+Math.max(0,...groups.map((group,index)=>Number(/^Audience (\d+)$/.exec(group.name)?.[1])||index+1))),
  });
  const issueText={
    empty:'Select at least one filter',
    incomplete:'Complete the highlighted filters.',
    unavailable:'Not enough data to calculate this audience',
    name:'Enter an audience name.',
  };

  window.createCampaignAudience = ({sample,draft,setDraft,panel,btn,field,select,active,live}) => {
    const {catalog}=sample;
    let products=sample.products,coupons=sample.coupons,registered=false;
    let filterSections=standardFilters;
    let state;
    const sampleFilters=new Map([...standardFilters.flatMap(([,items])=>items),['batch','Batch','single']].map(([id,label,type])=>{
      const evidence=catalog.filters.find(row=>row.id===id);
      return [id,{label,type,operators:operatorsByType[type],values:evidence?.values||[],available:Boolean(evidence?.available)}];
    }));

    let filters=sampleFilters;
    function selectSource(c) {
      registered=live.enabled(c);
      if(!registered){
        filters=sampleFilters;filterSections=standardFilters;products=sample.products;coupons=sample.coupons;
        return;
      }
      const rows=live.catalog()||[];
      filters=new Map(rows.map(row=>{
        const type=row.multiple?'multi':'single';
        return [row.key,{label:row.label,type,operators:operatorsByType[type],available:true,source:row.source,
          options:row.options,values:row.options.map(option=>option.value)}];
      }));
      filterSections=[['Card audience',rows.map(row=>[row.key,row.label])]];
      products=live.products();coupons=live.coupons();
    }
    function current(c) {
      selectSource(c);
      const key=H.channel()+'/'+c.id;
      if(state?.key!==key)state={key,checked:new Set(),job:null,feedback:null};
      return state;
    }
    function startCustom(c) {
      if(!groupsOf(c).length){
        c.audienceGroups=[newGroup([])];
        setDraft(c);
      }
    }
    function ruleIssue(rule) {
      if(!rule.filter)return 'empty';
      const filter=filters.get(rule.filter);
      if(!filter?.available)return 'unavailable';
      if(!rule.values.length||!rule.values.every(Boolean))return 'incomplete';
      if(!rule.values.every(value=>knownValue(filter,value)))return 'unavailable';
      if(!filter.operators.includes(rule.operator)&&!legacyOperators.has(rule.operator))return 'incomplete';
      return '';
    }
    function groupIssue(group) {
      if(!group.name.trim())return 'name';
      const includes=group.filters?.flat()||[];
      if(group.type==='custom'&&(!includes.length||includes.every(rule=>!rule.filter)))return 'empty';
      const issues=[...includes,...(group.exclusions?.flat()||[])].map(ruleIssue).filter(Boolean);
      if(issues.includes('unavailable'))return 'unavailable';
      return issues.length?'incomplete':'';
    }
    function metric(label,value) {
      return '<div class="ab-metric"><dt>'+h(label)+'</dt><dd>'+h(value)+'</dd></div>';
    }
    function resultFor(c,id) {
      return c.audienceSummary?.groups?.find(result=>result.id===id);
    }
    function criteria(group) {
      const describe=clauses=>(clauses||[]).map(clause=>clause.filter(rule=>rule.filter).map(rule=>
        (filters.get(rule.filter)?.label||rule.label||rule.filter)+' '+(labels[rule.operator]||'')+' '+
        rule.values.map(value=>valueLabel(rule.filter,value)).join(', ')
      ).join(' AND ')).filter(Boolean).join(' OR ');
      const includes=group.type==='remaining'?'All other eligible households':
        group.type==='recommended'?group.criteria||'Saved recommendation':describe(group.filters);
      const excludes=describe(group.exclusions);
      return [includes,excludes?'Exclude '+excludes:''].filter(Boolean).join(' · ');
    }
    function ruleAddress(id,i,j,key) {
      return 'data-id="'+h(id)+'" data-clause="'+i+'" data-rule="'+j+'" data-key="'+key+'"';
    }
    function ruleRow(group,rule,i,j) {
      const filter=filters.get(rule.filter);
      const issue=ruleIssue(rule);
      const invalid=state.checked.has(group.id)&&issue;
      const invalidAttr=invalid&&(!filter||!filter.available)?' aria-invalid="true"':'';
      const normalOptions=filterSections.map(([category,items])=>'<optgroup label="'+h(category)+'">'+items.map(([id,label])=>
        '<option value="'+h(id)+'"'+(id===rule.filter?' selected':'')+(filters.get(id).available?'':' disabled')+'>'+
        h(label)+(filters.get(id).available?'':' · Data Not Available')+'</option>').join('')+'</optgroup>').join('');
      const legacyOption=rule.filter&&(rule.filter==='batch'||!filter)?
        '<option value="'+h(rule.filter)+'" selected>'+h(filter?.label||rule.filter)+'</option>':'';
      const attribute='<select data-change="ab-rule" '+ruleAddress(group.id,i,j,'filter')+invalidAttr+'>'+
        (rule.filter?'':H.emptySelectOption())+normalOptions+legacyOption+'</select>';
      const operators=filter?[...(legacyOperators.has(rule.operator)?[rule.operator]:[]),...filter.operators]:[];
      const operator=select(operators.map(key=>[key,labels[key]]),rule.operator,'data-change="ab-rule" '+
        ruleAddress(group.id,i,j,'operator')+(filter?.available?'':' disabled'));
      const valueAttrs='data-change="ab-rule" '+ruleAddress(group.id,i,j,'value')+
        (invalid&&filter?.available?' aria-invalid="true"':'');
      const values=filter?[...new Set([...filter.values,...rule.values])]:[];
      const choiceLabel=value=>filter.options?.find(option=>option.value===value)?.label||valueLabel(rule.filter,value)+(knownValue(filter,value)?'':' · Data Not Available');
      const valueControl=filter?.available&&filter.type==='multi'&&!legacyOperators.has(rule.operator)?
        '<fieldset class="ab-value-checks"'+(invalid?' aria-invalid="true"':'')+'><legend>Value</legend>'+values.map(value=>'<label><input type="checkbox" '+
          valueAttrs+' value="'+h(value)+'"'+(rule.values.includes(value)?' checked':'')+'>'+h(choiceLabel(value))+'</label>').join('')+'</fieldset>':
        field('Value',select(values.map(value=>[value,choiceLabel(value)]),rule.values[0]||'',valueAttrs+(filter?.available?'':' disabled')));
      const source=filter?.source?'<small class="muted">'+h(filter.source)+'</small>':'';
      return '<div class="ab-filter-row">'+field('Attribute',attribute+source)+field('Operator',operator)+valueControl+
        btn('Remove','ab-remove-rule',ruleAddress(group.id,i,j,'remove')+' aria-label="Remove filter '+(j+1)+'"','ghost')+'</div>';
    }
    function rules(group) {
      return (group.filters||[]).map((clause,i)=>(i?'<span class="ab-or">OR</span>':'')+
        '<div class="ab-clause">'+clause.map((rule,j)=>(j?'<span class="ab-and">AND</span>':'')+ruleRow(group,rule,i,j)).join('')+'</div>').join('');
    }
    function groupCard(c,group,index) {
      const address='data-id="'+h(group.id)+'"';
      const clauses=group.filters||[];
      const result=resultFor(c,group.id);
      const issue=groupIssue(group);
      const checked=state.checked.has(group.id);
      const feedback=state.feedback?.id===group.id?state.feedback.message:'';
      let notice='';
      if(state.job)notice='<p class="small muted" role="status">Calculating…</p>';
      else if(feedback||result?.error||(checked&&issue))notice='<p class="mx-validation" role="alert">'+h(feedback||result?.error||issueText[issue])+'</p>';
      else if(result&&result.matching===(result.excluded||0))notice='<p class="small muted" role="status">'+(registered?'No registered cards match your filters':'No households match your filters')+'</p>';
      else if(!result&&issue==='unavailable')notice='<p class="small muted">Data Not Available</p>';

      const nameInput=field('Audience Name','<input maxlength="100" data-input="ab-name" '+address+
        ' value="'+h(group.name)+'"'+(checked&&issue==='name'?' aria-invalid="true"':'')+'>');
      const previewTotal='<div class="ab-result" aria-live="polite"><dl>'+metric(registered?'Matching cards':'Final Households',count(result?.error?null:result?.final))+'</dl></div>';
      const previewDetails=result&&!result.error?'<details class="ab-preview-details"><summary>Preview details</summary><dl class="ab-summary-details">'+
        metric(registered?'Matching cards':'Matching Households',count(result.matching))+
        metric('Last Updated',stamp(c.audienceSummary.lastUpdated))+'</dl></details>':'';
      const includes=group.type==='custom'?
        '<div class="ab-filters"><div class="ab-filter-head"><h4>Filters</h4>'+H.button('Add Filter','ab-add-rule',{
          variant:'ghost',size:'sm',icon:'plus',attrs:address+(clauses.flat().length>=12?' disabled':''),
        })+'</div>'+rules(group)+'</div>':
        '<p class="muted ab-saved-rule">'+h(group.type==='remaining'?'All other eligible households':group.criteria||'Saved recommendation')+'</p>';
      const name=audienceName(group,index);
      return '<section class="panel ab-audience-card" aria-label="'+h(name)+'" data-audience-card="'+h(group.id)+'">'+
        '<div class="ab-editor"><div class="ab-card-head">'+nameInput+previewTotal+'</div>'+includes+
        (group.exclusions?.some(clause=>clause.length)?'<p class="small muted">Saved exclusions still apply.</p>':'')+notice+
        '<div class="ab-card-footer">'+previewDetails+'<div class="ab-actions">'+btn('Remove Audience','ab-delete',address,'ghost')+
        btn('Preview Audience','ab-preview',address+(state.job?' disabled':''),'primary')+'</div></div></div></section>';
    }
    function summary(c,showReachDetails=false) {
      const report=c.audienceSummary;
      const results=(report?.groups||[]).filter(result=>!result.error);
      const hasResults=results.length>0;
      let details='';
      if(showReachDetails){
        details='<dl class="ab-summary-details">'+metric(registered?'Group matches':'Total Matching Households',count(hasResults?report.matching:null))+
          metric(registered?'Cards in multiple groups':'Overlapping Households',count(hasResults?report.overlapping:null))+'</dl>';
      }
      const updated=showReachDetails&&hasResults&&report.lastUpdated?
        '<p class="small muted ab-updated">'+(registered?'Last checked':'Sample data updated')+' · '+h(stamp(report.lastUpdated))+'</p>':'';
      return '<dl class="ab-summary-total">'+metric(registered?'Unique cards':showReachDetails?'Unique Households':'Final Households',count(hasResults?report.unique:null))+'</dl>'+
        details+'<p class="small muted ab-updated">'+results.length+' of '+groupsOf(c).length+' audiences previewed</p>'+updated;
    }
    function sampleNotice() {
      if(registered)return '';
      return '<div class="ab-sample-notice">'+H.badge('Sample data','neutral')+
        '<span>Preview audience groups and save drafts in this browser.</span></div>';
    }
    function render(c,readonly=false) {
      current(c);
      if(!readonly)startCustom(c);
      if(restorePreview(c)&&!readonly)setDraft(c);
      const groups=groupsOf(c);
      const heading='<header class="ab-heading"><div class="ab-heading-title"><h2>Audience</h2>'+
        (readonly||registered?'':H.badge('Sample data','neutral'))+'</div><p class="muted">'+(registered?'Choose which registered cards can see this campaign.':'Select the households you want to reach using behavioral and preference-based filters.')+'</p></header>';
      if(readonly)return '<div class="ab-page">'+heading+reviewGroups(c)+'</div>';
      return '<div class="ab-page ab-audience" data-ab-active>'+heading+'<div class="ab-workspace">'+
        '<section class="ab-build" aria-labelledby="ab-selection"><h2 id="ab-selection">Audience Selection</h2>'+
        groups.map((group,index)=>groupCard(c,group,index)).join('')+
        btn('Add Another Audience','ab-add-audience',groups.length>=20?'disabled':'','secondary')+'</section>'+
        '<aside class="ab-summary" aria-label="Audience Summary">'+panel('Audience Summary','<div aria-live="polite">'+summary(c,true)+'</div>')+
        '</aside></div></div>';
    }
    const previewIds = c => c.audienceSummary?.groups?.map(result=>result.id)||[];
    function previewableGroups(c) {
      const groups=groupsOf(c), ready=groups.filter(group=>!groupIssue(group));
      return groups.some(group=>group.type!=='remaining'&&!ready.includes(group))?
        ready.filter(group=>group.type!=='remaining'):ready;
    }
    function updatePreview(c,ids,ready=previewableGroups(c)) {
      const groups=ready.filter(group=>ids.includes(group.id));
      c.audienceSummary=groups.length?sample.preview(groups,ready):null;
    }
    function restorePreview(c) {
      const report=c.audienceSummary;
      if(!report||registered)return false;
      const ready=previewableGroups(c), ids=previewIds(c);
      if(report.allMatches&&ids.every(id=>ready.some(group=>group.id===id)))return false;
      updatePreview(c,ids,ready);
      delete c.audienceRefreshThrough;
      return true;
    }
    function invalidate(c,id) {
      const ids=previewIds(c);
      const affected=[id];
      // Saved catch-all audiences depend on the filters in the other groups.
      affected.push(...groupsOf(c).filter(group=>group.type==='remaining').map(group=>group.id));
      if(registered)c.audienceSummary=null;
      else if(ids.some(id=>affected.includes(id)))updatePreview(c,ids.filter(id=>!affected.includes(id)));
      state.job=null;
      state.feedback=null;
    }
    function groupIndex(c,el) {
      return groupsOf(c).findIndex(group=>group.id===el.dataset.id);
    }
    function focusRule(target) {
      const {id,clause,rule,key}=target.dataset;
      const fields=document.querySelectorAll('#content [data-change="ab-rule"]');
      [...fields].find(el=>el.dataset.id===id&&el.dataset.clause===clause&&
        el.dataset.rule===rule&&el.dataset.key===key&&(target.type!=='checkbox'||el.value===target.value))?.focus({preventScroll:true});
    }
    async function calculate(c,id) {
      const model=current(c);
      const job=model.job={};
      model.feedback=null;
      H.render();
      await new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)));
      if(state!==model||model.job!==job)return;
      if(!active(c)||model.key!==H.channel()+'/'+c.id)return;
      const latest=draft();
      try {
        if(registered){
          const ids=new Set([...previewIds(latest),id]);
          const groups=previewableGroups(latest).filter(group=>ids.has(group.id));
          const report=await live.preview(groups);
          if(state!==model||model.job!==job||!active(c))return;
          const updated=draft();
          updated.audienceSummary=report;
          setDraft(updated);
        }else{
          updatePreview(latest,[...previewIds(latest),id]);
          setDraft(latest);
        }
      }catch(error){
        if(state!==model||model.job!==job)return;
        model.feedback={id,message:error.message||'Preview failed. Try again.'};
      }finally{if(model.job===job)model.job=null;}
      if(document.querySelector('.ab-audience'))H.render();
    }
    H.action('ab-name',el=>{
      const c=draft(), index=groupIndex(c,el), group=groupsOf(c)[index];
      group.name=el.value;
      setDraft(c);
      const name=audienceName(group,index);
      const card=el.closest('[data-audience-card]');
      card.setAttribute('aria-label',name);
      if(el.value.trim())el.removeAttribute('aria-invalid');
    });
    H.action('ab-add-audience',()=>{
      const c=draft(),groups=groupsOf(c);
      if(groups.length>=20)return;
      const group=newGroup(groups);
      groups.push(group);
      invalidate(c,group.id);
      setDraft(c);H.render();
      document.querySelector('[data-audience-card="'+CSS.escape(group.id)+'"] [data-input="ab-name"]')?.focus();
    });
    H.action('ab-rule',el=>{
      const c=draft(), index=groupIndex(c,el);
      const {clause,rule,key}=el.dataset;
      const target=groupsOf(c)[index].filters[Number(clause)][Number(rule)];
      if(key==='filter'){
        Object.assign(target,{filter:el.value,operator:filters.get(el.value)?.operators[0]||'',values:[]});
      }else if(key==='operator'){
        const legacy=legacyOperators.has(target.operator);
        target.operator=el.value;
        if(legacy!==legacyOperators.has(el.value))target.values=[];
      }else if(el.type==='checkbox'){
        target.values=el.checked?[...target.values,el.value]:target.values.filter(v=>v!==el.value);
      }else target.values=el.value?[el.value]:[];
      invalidate(c,el.dataset.id);
      setDraft(c);H.render();focusRule(el);
    });
    H.action('ab-add-rule',el=>{
      const c=draft(), index=groupIndex(c,el), group=groupsOf(c)[index];
      const clauses=group.filters||=[];
      if(!clauses.length)clauses.push([]);
      clauses.at(-1).push(emptyRule());
      invalidate(c,group.id);
      setDraft(c);H.render();
      focusRule({dataset:{id:group.id,clause:String(clauses.length-1),rule:String(clauses.at(-1).length-1),key:'filter'}});
    });
    H.action('ab-remove-rule',el=>{
      const c=draft(), index=groupIndex(c,el);
      const {clause,rule}=el.dataset;
      const clauses=groupsOf(c)[index].filters;
      clauses[Number(clause)].splice(Number(rule),1);
      if(!clauses[Number(clause)].length)clauses.splice(Number(clause),1);
      invalidate(c,el.dataset.id);
      setDraft(c);H.render();
    });
    H.action('ab-preview',el=>{
      const c=draft(), group=groupsOf(c)[groupIndex(c,el)];
      const issue=groupIssue(group);
      if(issue||!previewableGroups(c).includes(group)){
        state.checked.add(group.id);
        state.feedback=issue?null:{id:group.id,message:'Complete the other audiences before previewing remaining households.'};
        H.render();
        document.querySelector('[data-audience-card="'+CSS.escape(group.id)+'"] [aria-invalid="true"]')?.focus();
        return;
      }
      void calculate(c,group.id);
    });
    H.action('ab-delete',el=>{
      const c=draft(), index=groupIndex(c,el);
      const group=groupsOf(c)[index];
      if(!group)return;
      H.dialog('Remove Audience?','<p>Remove '+h(audienceName(group,index))+' and its Experience from this draft?</p>',
        btn('Cancel','ab-close','','ghost')+btn('Remove Audience','ab-delete-confirm','data-id="'+h(group.id)+'"','danger'));
    });
    H.action('ab-close',()=>H.close());
    H.action('ab-delete-confirm',el=>{
      const c=draft(),index=groupIndex(c,el);
      if(index<0)return;
      H.close();
      state.checked.delete(el.dataset.id);
      c.audienceGroups.splice(index,1);
      invalidate(c,el.dataset.id);
      startCustom(c);
      setDraft(c);H.render();
    });

    function experience(c,readonly=false) {
      selectSource(c);
      const groups=groupsOf(c);
      const showGroupNames=readonly||groups.length>1;
      return '<div class="ab-page" data-ab-active>'+groups.map(group=>{
        const exp=group.experience||{},addr='data-id="'+h(group.id)+'" ';
        const control=(label,key,type='text',max=100)=>field(label,'<input type="'+type+'" value="'+h(exp[key]||'')+'" maxlength="'+max+'" data-input="ab-experience" '+addr+'data-key="'+key+'">');
        const product=products.find(row=>row.id===exp.productId);
        const selectedCoupon=coupons.find(row=>row.id===exp.couponId);
        return panel(showGroupNames?group.name:'',readonly?'<dl class="ab-metrics">'+
          metric('Destination',exp.destinationType==='product'?product?.title||exp.productTitle||'Channel product':exp.url||'—')+
          metric('Coupon',selectedCoupon?.title||exp.couponTitle||(exp.couponId?'Assigned coupon':'—'))+
          metric('Offer title',exp.title||'—')+'</dl>':
          '<div class="ab-exp-fields">'+field('Destination type',select([['product','Channel product'],['activity','Content or service page']],
            exp.destinationType||'','data-change="ab-experience" '+addr+'data-key="destinationType"'))+
          (exp.destinationType==='product'?field('Product',select(products.map(row=>[row.id,row.title]),
            exp.productId||'','data-change="ab-experience" '+addr+'data-key="productId"')):
            exp.destinationType==='activity'?control('Content or service URL','url','url',2048):'')+
          control('Offer title (optional)','title')+control('Offer details (optional)','detail','text',120)+
          field('Coupon',select([['','No coupon'],...(exp.couponId&&!selectedCoupon?[[exp.couponId,'Unavailable coupon']]:[]),
            ...coupons.map(row=>[row.id,row.title])],exp.couponId||'','data-change="ab-experience" '+addr+'data-key="couponId"'))+'</div>');
      }).join('')+'</div>';
    }
    H.action('ab-experience',el=>{
      const c=draft(),group=groupsOf(c).find(g=>g.id===el.dataset.id);
      if(!group)return;
      const key=el.dataset.key;
      group.experience={...group.experience,[key]:el.value};
      if(key==='couponId')group.experience.couponTitle=coupons.find(row=>row.id===el.value)?.title||'';
      if(key==='productId')group.experience.productTitle=products.find(row=>row.id===el.value)?.title||'';
      setDraft(c);
      if(key==='destinationType')H.render();
    });
    function usable(c) {
      selectSource(c);
      restorePreview(c);
      const groups=groupsOf(c), results=c.audienceSummary?.groups||[];
      return groups.length>0&&groups.length===results.length&&groups.every((group,index)=>
        !groupIssue(group)&&group.id===results[index].id&&!results[index].error);
    }
    function experienceIssues(c) {
      selectSource(c);
      if(!registered)return sample.experienceIssues(groupsOf(c));
      return groupsOf(c).flatMap(group=>{
        const e=group.experience||{};
        const valid=e.destinationType==='product'?products.some(row=>row.id===e.productId):
          e.destinationType==='activity'&&/^https:\/\/[^\s/@]+(?:[/?#]|$)/i.test(e.url||'');
        return valid?[]:[group.name+' needs an available destination.'];
      });
    }
    function reviewGroups(c) {
      return panel('Audience Segments','<ul class="ab-review-segments">'+groupsOf(c).map((group,index)=>
        '<li><div><strong>'+h(audienceName(group,index))+'</strong><small>'+h(criteria(group))+'</small></div>'+
        '<strong>'+count(resultFor(c,group.id)?.final)+'</strong></li>').join('')+'</ul>');
    }
    function review(c,readonly) {
      selectSource(c);
      restorePreview(c);
      const issues=readonly?[]:experienceIssues(c);
      return '<div class="ab-page" data-ab-active>'+reviewGroups(c)+panel('Audience Summary',summary(c))+
        panel('Group Experiences','<dl class="ab-metrics">'+groupsOf(c).map(group=>{
          const exp=group.experience||{};
          const destination=exp.destinationType==='product'?products.find(row=>row.id===exp.productId)?.title||exp.productTitle||(registered?'Channel product':'Sample product'):exp.url;
          return metric(group.name,[destination,exp.couponTitle].filter(Boolean).join(' · ')||'Choose an experience');
        }).join('')+'</dl>')+
        (readonly?'':panel('Group Experience Checks',issues.length?'<ul class="mx-issues">'+
          issues.map(issue=>'<li>'+h(issue)+'</li>').join('')+'</ul>':'<p role="status">All audience groups are ready for this preview.</p>'))+'</div>';
    }
    function publishCheck(c) {
      const issues=experienceIssues(c);
      if(!usable(c))issues.unshift('Preview each audience before continuing.');
      return [!issues.length,issues.join(' ')];
    }
    return {render,experience,review,usable,experienceIssues,publishCheck,sampleNotice,startCustom};
  };
})();
