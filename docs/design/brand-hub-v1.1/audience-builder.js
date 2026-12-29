(() => {
  'use strict';
  const H = window.Hub;
  const { h } = H;

  const labels = {is:'Is',is_not:'Is not',any:'Is any of',all:'Is all of',none:'Is none of',
    contains:'Contains',not_contains:'Does not contain'};
  const shoppingFilterLabels = {
    shopping_list_interest:'Items on shopping list',
    purchase_intent:'Recent product interest',
    replenishment_cycle:'Reported restock frequency',
  };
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
      ['shopping_list_interest',shoppingFilterLabels.shopping_list_interest,'multi'],
      ['purchase_intent',shoppingFilterLabels.purchase_intent,'single'],
      ['replenishment_cycle',shoppingFilterLabels.replenishment_cycle,'single'],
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
  const stamp = value => window.WorkspaceTime.formatDisplay(value)||'—';
  const emptyRule = () => ({filter:'',operator:'',values:[]});
  const groupsOf = c => c.audienceGroups||[];
  const valueLabel = (id,value) => id==='purchase_history'&&value==='First-time'?'First-time Buyer':value;
  const knownValue = (filter,value) => filter.values.some(available=>available.toLowerCase()===value.trim().toLowerCase());
  const audienceName = (group,index) => group.name.trim()||'Audience '+(index+1);
  const newGroup = (groups,registered) => ({
    id:crypto.randomUUID(),type:'custom',exclusions:[],
    ...(registered?{libraryCandidate:true,cardScope:'all',batchIds:[],filters:[]}:{filters:[[emptyRule()]]}),
    name:'Audience '+(1+Math.max(0,...groups.map((group,index)=>Number(/^(?:Audience|Rule) (\d+)$/.exec(group.name)?.[1])||index+1))),
  });
  const issueText={
    copy:'Save or cancel the audience copy first.',
    empty:'Select at least one filter',
    batches:'Select at least one batch.',
    incomplete:'Complete the highlighted filters.',
    unavailable:'Not enough data to calculate this audience',
    name:'Enter an audience name.',
  };

  function field(label,control,required=false) {
    const labeled=control.includes('aria-label=')?control:control.replace(/^<(select|input|textarea)\b/,'<$1 aria-label="'+h(label)+'"');
    return '<label class="field"><span>'+h(label)+(required?H.requiredMark:'')+'</span>'+labeled+'</label>';
  }
  function select(options,value,attrs) {
    const hasSelection=options.some(([key])=>String(key)===String(value));
    return '<select '+attrs+'>'+(hasSelection?'':H.emptySelectOption())+options.map(([key,label])=>
      '<option value="'+h(key)+'"'+(String(key)===String(value)?' selected':'')+'>'+h(label)+'</option>').join('')+'</select>';
  }

  const actions=new Map();
  window.createCampaignAudience = ({sample,draft,setDraft,panel,btn,destinationError=()=>'',active,live,survey=false,renderSurface,onLiveUpdate,nameConflict,onNameChange,onCopyResolved,savedAudiences}) => {
    const host=window.Hub;
    const H={...host,render:renderSurface||(()=>host.render()),action(id,callback){
      const handlers=actions.get(id)||{};
      handlers[survey?'survey':'banner']=callback;
      actions.set(id,handlers);
      host.action(id,(...args)=>(host.ctx?.path?.startsWith('/brand/resources/surveys')?handlers.survey:handlers.banner)?.(...args));
    }};
    const {catalog}=sample;
    let products=sample.products,registered=false;
    let filterSections=standardFilters;
    let state;
    let audienceDialog;
    function createGroup(c) {
      const groups=groupsOf(c), isRegistered=live.enabled(c);
      const group=newGroup(groups,isRegistered);
      // An unresolved AI audience must stay empty until the brand makes a choice.
      if(c.ai&&isRegistered){
        group.cardScope='batches';
        group.name=(c.name||'Banner').slice(0,70)+' · '+group.id.slice(0,8);
      }
      const name=c.name?.trim();
      if(!survey&&isRegistered&&c.id==='new'&&!groups.length&&name){
        const suffix=' audience';
        const prefix=name.slice(0,100-suffix.length).replace(/[\uD800-\uDBFF]$/,'').trimEnd();
        group.name=prefix+suffix;
      }
      return group;
    }
    const sampleFilters=new Map([...standardFilters.flatMap(([,items])=>items),['batch','Batch','single']].map(([id,label,type])=>{
      const evidence=catalog.filters.find(row=>row.id===id);
      return [id,{label,type,operators:operatorsByType[type],values:evidence?.values||[],available:Boolean(evidence?.available)}];
    }));

    let filters=sampleFilters;
    const liveSurface=()=>document.querySelector(survey?'[data-survey-group-editor] [data-ab-live-summary]':'#content .ab-combined [data-ab-live-summary]');
    host.afterRender(()=>{
      if(state&&!liveSurface()){
        cancelLive(state);
        state.liveEntered=false;
      }
    });
    function selectSource(c) {
      registered=live.enabled(c);
      if(!registered){
        filters=sampleFilters;filterSections=standardFilters;products=sample.products;
        return;
      }
      const rows=(live.catalog()||[]).filter(row=>{
        if(host.channel?.()!=='amazon')return true;
        if(['coupon_engagement','klaviyo_segment','toki_tier','points_balance','amazon_asin'].includes(row.key))return false;
        return !['purchase_history','replenishment_cycle','subscription_interest'].includes(row.key)||row.source==='survey';
      });
      filters=new Map(rows.map(row=>{
        const type=row.multiple?'multi':'single';
        return [row.key,{label:host.channel?.()==='amazon'&&row.key==='purchase_history'?'Reported purchase history':shoppingFilterLabels[row.key]||row.label,type,operators:operatorsByType[type],available:true,source:row.source,
          options:row.options,values:row.options.map(option=>option.value)}];
      }));
      const memberFilters=[['toki_tier',memberKinds.get('toki_tier').name,'single'],['klaviyo_segment',memberKinds.get('klaviyo_segment').name,'multi']];
      filterSections=[...standardFilters,['Member targeting',memberFilters]].map(([category,items])=>[category,items.filter(([id])=>filters.has(id))])
        .filter(([,items])=>items.length);
      products=live.products();
    }
    function current(c) {
      selectSource(c);
      const key=H.channel()+'/'+c.id;
      if(state?.key!==key){
        if(state)cancelLive(state);
        state={key,checked:new Set(),job:null,feedback:null};
      }
      return state;
    }
    function startCustom(c) {
      if(!groupsOf(c).length){
        c.audienceGroups=[createGroup(c)];
        setDraft(c);
      }
    }
    // Provider IDs are stable targeting values, never display names.
    const memberKinds=new Map([
      ['klaviyo_segment',{name:'Klaviyo segment',missing:'Segment unavailable'}],
      ['toki_tier',{name:'TOKI membership tier',missing:'Tier unavailable'}]
    ]);
    function ruleName(rule){
      return filters.get(rule.filter)?.label||memberKinds.get(rule.filter)?.name||rule.label||rule.filter;
    }
    function memberLabel(key,value){
      const label=filters.get(key)?.options?.find(option=>option.value===value)?.label?.trim();
      return label&&label!==value?label:null;
    }
    function displayValue(key,value){
      const kind=memberKinds.get(key);
      if(kind&&!survey){
        if(registered&&!live.catalog())return 'Loading…';
        return memberLabel(key,value)||kind.missing;
      }
      return filters.get(key)?.options?.find(option=>option.value===value)?.label||valueLabel(key,value);
    }
    function missingMember(group){
      return !survey&&[...(group.filters||[]),...(group.exclusions||[])].flat().some(rule=>
        memberKinds.has(rule.filter)&&rule.values.some(value=>!memberLabel(rule.filter,value)));
    }
    function ruleIssue(rule) {
      if(!rule.filter)return 'empty';
      const filter=filters.get(rule.filter);
      if(!filter?.available)return 'unavailable';
      if(!rule.values.length||!rule.values.every(Boolean))return 'incomplete';
      if(!survey&&memberKinds.has(rule.filter)&&rule.values.some(value=>!memberLabel(rule.filter,value)))return 'unavailable';
      if(!rule.values.every(value=>knownValue(filter,value)))return 'unavailable';
      if(!filter.operators.includes(rule.operator)&&!legacyOperators.has(rule.operator))return 'incomplete';
      return '';
    }
    function groupIssue(group) {
      if(!group.name.trim())return 'name';
      const includes=group.filters?.flat()||[];
      if(registered&&group.cardScope==='batches'){
        const choices=new Set(live.batches().map(box=>box.id));
        if(!group.batchIds?.length||group.batchIds.some(id=>!choices.has(id)))return 'batches';
      }
      const scopeOnly=registered&&['all','batches'].includes(group.cardScope)&&group.filters?.length===0;
      if(group.type==='custom'&&!scopeOnly&&(!includes.length||includes.every(rule=>!rule.filter)))return 'empty';
      const issues=[...includes,...(group.exclusions?.flat()||[])].map(ruleIssue).filter(Boolean);
      if(issues.includes('unavailable'))return 'unavailable';
      return issues.length?'incomplete':'';
    }
    function pendingCopyIssue(c) {
      const copy=groupsOf(c).find(group=>group.duplicatePending);
      return copy?{message:issueText.copy,field:'[data-do="ab-template-save"][data-id="'+CSS.escape(copy.id)+'"]'}:null;
    }
    function configurationIssue(c) {
      const copy=pendingCopyIssue(c);
      if(copy)return copy;
      for(const group of groupsOf(c)){
        const problem=groupIssue(group);
        if(!problem)continue;
        const card='[data-audience-card="'+CSS.escape(group.id)+'"]';
        if(problem==='name')return {message:issueText.name,field:card+' [data-input="ab-name"]'};
        if(problem==='batches')return {message:issueText.batches,field:card+' [data-change="ab-batch"]',fallback:card+' [data-change="ab-scope"]'};
        for(const [i,clause] of (group.filters||[]).entries()){
          for(const [j,rule] of clause.entries()){
            const issue=ruleIssue(rule);
            if(!issue)continue;
            const filter=filters.get(rule.filter);
            const control=key=>card+' [data-clause="'+i+'"][data-rule="'+j+'"][data-key="'+key+'"]';
            if(!rule.filter)return {message:'Choose what to filter by.',field:control('filter')};
            if(!filter?.available)return {message:'Choose an available filter.',field:control('filter')};
            if(!filter.operators.includes(rule.operator)&&!legacyOperators.has(rule.operator))
              return {message:'Choose a filter condition.',field:control('operator')};
            return {message:'Choose a filter value.',field:control('value')};
          }
        }
        return {message:issueText[problem],field:card};
      }
      return null;
    }
    function metric(label,value) {
      return '<div class="ab-metric"><dt>'+h(label)+'</dt><dd>'+h(value)+'</dd></div>';
    }
    function resultFor(c,id) {
      return c.audienceSummary?.groups?.find(result=>result.id===id);
    }
    function describeRules(clauses) {
      return (clauses||[]).map(clause=>clause.filter(rule=>rule.filter).map(rule=>
        ruleName(rule)+' '+(labels[rule.operator]||'')+' '+
        rule.values.map(value=>displayValue(rule.filter,value)).join(', ')
      ).join(' AND ')).filter(Boolean).join(' OR ');
    }
    function batchDescription(ids) {
      if(live.batchesLoading?.())return 'Loading batches…';
      const batches=live.batches();
      return 'Batches · '+ids.map(id=>batches.find(box=>box.id===id)?.label||'Unavailable batch').join(', ');
    }
    function criteria(group) {
      const includes=group.type==='remaining'?'All other eligible households':
        group.type==='recommended'?group.criteria||'Saved recommendation':describeRules(group.filters);
      const excludes=describeRules(group.exclusions);
      const scope=registered&&group.pilotSn?'Test card only · '+group.pilotSn:registered?(group.cardScope==='batches'?batchDescription(group.batchIds||[]):'All registered cards in this channel'):'';
      return [scope,includes,excludes?'Exclude '+excludes:''].filter(Boolean).join(' · ');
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
        '<option value="'+h(id)+'"'+(id===rule.filter?' selected':'')+(filters.get(id).available?(id==='klaviyo_segment'&&H.campaignGate?.segmentsLocked()?' disabled data-connection-locked':''):' disabled')+'>'+
        h(label)+(filters.get(id).available?'':' · Data Not Available')+'</option>').join('')+'</optgroup>').join('');
      const legacyOption=rule.filter&&(rule.filter==='batch'||!filter)?
        '<option value="'+h(rule.filter)+'" selected>'+h(ruleName(rule))+'</option>':'';
      const attribute='<select data-change="ab-rule" '+ruleAddress(group.id,i,j,'filter')+invalidAttr+(survey?' required':'')+'>'+
        (rule.filter?'':H.emptySelectOption())+normalOptions+legacyOption+'</select>';
      const operators=filter?[...(legacyOperators.has(rule.operator)?[rule.operator]:[]),...filter.operators]:[];
      const operator=select(operators.map(key=>[key,labels[key]]),rule.operator,'data-change="ab-rule" '+
        ruleAddress(group.id,i,j,'operator')+(filter?.available?'':' disabled')+(survey?' required':''));
      const valueAttrs='data-change="ab-rule" '+ruleAddress(group.id,i,j,'value')+
        (invalid&&filter?.available?' aria-invalid="true"':'');
      const values=filter?[...new Set([...filter.values,...rule.values])]:memberKinds.has(rule.filter)&&!survey?rule.values:[];
      const choiceLabel=value=>displayValue(rule.filter,value)+(!filter||(!survey&&memberKinds.has(rule.filter))||knownValue(filter,value)?'':' · Data Not Available');
      const valueControl=filter?.available&&filter.type==='multi'&&!legacyOperators.has(rule.operator)?
        '<fieldset class="ab-value-checks"'+(invalid?' aria-invalid="true"':'')+'><legend>Value'+(survey?H.requiredMark:'')+'</legend>'+values.map(value=>'<label><input type="checkbox" '+
          valueAttrs+' value="'+h(value)+'"'+(rule.values.includes(value)?' checked':'')+'>'+h(choiceLabel(value))+'</label>').join('')+'</fieldset>':
        field('Value',select(values.map(value=>[value,choiceLabel(value)]),rule.values[0]||'',valueAttrs+(filter?.available?'':' disabled')+(survey?' required':'')),survey);
      const source=filter?.source?'<small class="muted">'+h(filter.source)+'</small>':'';
      const removeLabel='Remove filter '+(j+1);
      const remove=registered?H.button(removeLabel,'ab-remove-rule',{icon:'close',iconOnly:true,
        attrs:{'data-id':group.id,'data-clause':i,'data-rule':j,title:removeLabel}}):
        btn('Remove','ab-remove-rule',ruleAddress(group.id,i,j,'remove')+' aria-label="'+removeLabel+'"','ghost');
      return '<div class="ab-filter-row">'+field('Filter by',attribute+source,survey)+field('Condition',operator,survey)+valueControl+remove+'</div>';
    }
    function addAndCondition(group,index) {
      const clause=group.filters?.[index];
      const label=clause?'Add AND condition':'Add Filter';
      return H.button(label,'ab-add-rule',{variant:clause?'ghost':'secondary',size:'sm',icon:'plus',
        attrs:{'data-id':group.id,'data-clause':index,disabled:clause?.length>=15}});
    }
    function rules(group) {
      return (group.filters||[]).map((clause,i)=>{
        const canAppend=registered&&i<group.filters.length-1;
        const add=canAppend?addAndCondition(group,i):'';
        return (i?'<span class="ab-or">OR</span>':'')+'<div class="ab-clause">'+clause.map((rule,j)=>
          (j?'<span class="ab-and">AND</span>':'')+ruleRow(group,rule,i,j)).join('')+add+'</div>';
      }).join('');
    }
    function cardScope(group,checked,loading) {
      if(!registered)return '';
      if(group.pilotSn)return '<p>Test card only · '+h(group.pilotSn)+'</p>';
      const attrs='data-id="'+h(group.id)+'"';
      const selected=group.cardScope==='batches';
      const controlAttrs='data-change="ab-scope" '+attrs+(loading&&!live.batchStatus?' disabled':'')+(survey?' required':'');
      const choices=[['all','All'],['batches','By batch']];
      const range=field('Targeting method',select(choices,selected?'batches':'all',controlAttrs),survey);
      if(!selected||loading&&!live.batchStatus)return range;
      if(live.batchStatus?.())return range+live.batchStatus();
      const batches=live.batches();
      const options=batches.map(box=>'<label><input type="checkbox" data-change="ab-batch" '+attrs+' value="'+h(box.id)+'"'+
        (group.batchIds?.includes(box.id)?' checked':'')+'>'+h(box.label)+'</label>').join('');
      return range+'<fieldset class="ab-value-checks"'+(checked&&!group.batchIds?.length?' aria-invalid="true"':'')+
        '><legend>Batches'+(survey?H.requiredMark:'')+'</legend>'+(options||'<p class="muted">No batches in this channel.</p>')+'</fieldset>';
    }
    function groupCard(c,group,index,loading) {
      const address='data-id="'+h(group.id)+'"';
      const clauses=group.filters||[];
      const result=resultFor(c,group.id);
      const issue=groupIssue(group);
      if(group.audienceId){
        const actions=savedAudiences?.enabled()?btn('Use saved audience','ab-library',address,'secondary')+
          btn('Duplicate audience','ab-duplicate',address,'secondary'):'';
        return '<section class="panel ab-audience-card" aria-label="'+h(group.name)+'" data-audience-card="'+h(group.id)+'">'+
          '<div class="ab-editor"><strong>'+h(group.name)+'</strong><p>'+h(criteria(group))+'</p>'+
          '<div class="ab-saved-actions">'+actions+'</div></div></section>';
      }
      const checked=state.checked.has(group.id);
      const feedback=state.feedback?.id===group.id?state.feedback.message:'';
      let notice='';
      if(state.job&&!registered)notice='<p class="small muted" role="status">Calculating…</p>';
      else if(feedback||result?.error||(checked&&issue&&!survey))notice='<p class="mx-validation" role="alert">'+
        h(feedback||result?.error||issueText[issue])+'</p>';
      else if(result?.requiresLogin)notice='<p class="small muted" role="status">Customer sign-in is required to determine coverage.</p>';
      else if(!registered&&result&&result.matching===(result.excluded||0))notice='<p class="small muted" role="status">No households match your filters</p>';
      else if(!result&&issue==='unavailable')notice='<p class="small muted">Data Not Available</p>';

      const duplicate=nameConflict?.(c,group);
      const nameInput=field('Audience Name','<input maxlength="100" data-input="ab-name" '+address+
        ' value="'+h(group.name)+'"'+(loading?' readonly aria-busy="true"':'')+(survey?' required':'')+
        (duplicate||checked&&issue==='name'?' aria-invalid="true"':'')+(duplicate?' aria-describedby="mx-banner-validation"':'')+'>',survey);
      const fields=registered?'<div class="ab-rule-fields">'+nameInput+cardScope(group,checked,loading)+'</div>':
        '<div class="ab-card-head">'+nameInput+'<div class="ab-result" aria-live="polite"><dl>'+
        metric('Final Households',count(result?.error?null:result?.final))+'</dl></div></div>';
      if(loading)return '<section class="panel ab-audience-card" aria-label="'+h(audienceName(group,index))+'" data-audience-card="'+h(group.id)+'">'+
        '<div class="ab-editor">'+fields+'</div></section>';
      const previewDetails=!registered&&result&&!result.error?'<details class="ab-preview-details"><summary>Preview details</summary><dl class="ab-summary-details">'+
        metric('Matching Households',count(result.matching))+
        metric('Last Updated',stamp(c.audienceSummary.lastUpdated))+'</dl></details>':'';
      const addFilter=registered?'':H.button('Add Filter','ab-add-rule',{variant:'ghost',size:'sm',icon:'plus',
        attrs:address+(clauses.flat().length>=12?' disabled':'')});
      const filterActions=registered?'<div class="ab-filter-actions">'+(clauses.length
        ?H.choiceMenu('Add condition',addAndCondition(group,clauses.length-1),H.button('Add OR condition','ab-add-clause',
          {variant:'ghost',size:'sm',icon:'plus',attrs:{'data-id':group.id,disabled:clauses.length>=8}}))
        :addAndCondition(group,0))+'</div>':'';
      const includes=group.type==='custom'?
        '<div class="ab-filters"><div class="ab-filter-head"><h4>Filters</h4>'+addFilter+'</div>'+rules(group)+
        (registered&&!clauses.length?'<p class="small muted ab-filter-empty">All cards in the selected range can match.</p>':'')+
        filterActions+'</div>':
        '<p class="muted ab-saved-rule">'+h(group.type==='remaining'?'All other eligible households':group.criteria||'Saved recommendation')+'</p>';
      const name=audienceName(group,index);
      const footer=registered?'':'<div class="ab-card-footer">'+previewDetails+'<div class="ab-actions">'+
        btn('Remove Audience','ab-delete',address,'ghost')+
        btn('Check audience size','ab-preview',address+(state.job?' disabled':''),'primary')+'</div></div>';
      const reuse=registered&&group.type==='custom'&&savedAudiences?.enabled();
      const picker=reuse&&!group.duplicatePending?'<div class="ab-saved-actions">'+btn('Use saved audience','ab-library',address,'secondary')+'</div>':'';
      const source=group.sourceAudience?.name?'<p class="small muted">Based on '+h(group.sourceAudience.name)+'</p>':'';
      const saving=state.templateSaves?.get(group.id)?.pending;
      const save=reuse?'<div class="ab-saved-actions">'+btn(group.duplicatePending?'Save as new audience':'Save audience','ab-template-save',address+
        (issue||saving?' disabled':'')+(saving?' aria-busy="true"':''),'ghost')+'</div>':'';
      const exclusions=describeRules(group.exclusions);
      let excludeControls=exclusions?'<p class="small muted">Exclude '+h(exclusions)+'</p>':'';
      if(group.duplicatePending){
        const excluded={...group,filters:group.exclusions||[]};
        const last=excluded.filters.length-1;
        const add=last<0?btn('Add exclusion','ab-add-rule',address,'secondary'):
          H.choiceMenu('Add exclusion condition',addAndCondition(excluded,last),H.button('Add OR condition','ab-add-clause',
            {variant:'ghost',size:'sm',attrs:{'data-id':group.id,disabled:excluded.filters.length>=8}}));
        excludeControls='<div class="ab-filters" data-rule-side="exclusions"><h4>Exclusions</h4>'+rules(excluded)+add+'</div>';
      }
      return '<section class="panel ab-audience-card" aria-label="'+h(name)+'" data-audience-card="'+h(group.id)+'">'+
        '<div class="ab-editor">'+picker+fields+source+includes+
        excludeControls+notice+
        save+(group.duplicatePending?btn('Cancel copy','ab-cancel-copy',address+(saving?' disabled':''),'ghost'):'')+footer+'</div></section>';
    }
    function summary(c,showPreviewProgress=false) {
      const report=c.audienceSummary;
      const results=(report?.groups||[]).filter(result=>!result.error);
      const hasResults=results.length>0;
      const updated=hasResults&&!report.estimate&&report.lastUpdated?
        '<p class="small muted ab-updated">'+(registered?'Last checked':'Sample data updated')+' · '+h(stamp(report.lastUpdated))+'</p>':'';
      if(registered){
        const groups=groupsOf(c);
        if(groups.length===1&&groups[0].pilotSn)return '<p>The signed-in shopper must also match the source campaign audience.</p>';
        const complete=hasResults&&results.length===groups.length&&groups.every(group=>results.some(result=>result.id===group.id));
        const running=showPreviewProgress&&state.liveRequest?.pending;
        const failed=showPreviewProgress&&state.liveRequest?.error;
        const issue=showPreviewProgress&&state.liveIssue;
        const ready=complete&&!running&&!failed&&!issue;
        const verifiedNote=report?.verifiedPersonal?(report.unique===0
          ?'Matching customer-based filters requires cards linked to verified customer profiles. If cards have not been distributed or customers have not signed in yet, 0 matches is expected.'
          :'Based on verified customer data.') : '';
        const status=running?'<p class="small muted ab-updated">'+(state.liveRequest.preparing?'Preparing audience data…':'Calculating…')+'</p>':
          failed?'<p class="mx-validation ab-updated" role="alert">Could not calculate matching cards.</p>'+
            H.button('Try again','ab-live-retry',{variant:'secondary',size:'sm'}):
          issue?'<p class="small muted ab-updated">'+h(issue)+'</p>':
          ready&&results.some(result=>result.requiresLogin)?'<p class="small muted ab-updated">Customer sign-in is required to determine coverage.</p>':
          ready?updated+(verifiedNote?'<p class="small muted ab-updated">'+h(verifiedNote)+'</p>':''):'';
        return '<dl class="ab-summary-total">'+metric('Matched magnets',count(ready?report.unique:null))+'</dl>'+status;
      }
      const progress=showPreviewProgress?
        '<p class="small muted ab-updated">'+results.length+' of '+groupsOf(c).length+' audiences previewed</p>':'';
      return '<dl class="ab-summary-total">'+metric('Unique Households',count(hasResults?report.unique:null))+'</dl>'+progress+updated;
    }
    function sampleNotice(message='Preview your audience and save drafts in this browser.',id='') {
      return '<div class="ab-sample-notice">'+H.badge('Sample data','neutral')+
        '<span'+(id?' id="'+h(id)+'"':'')+'>'+h(message)+'</span></div>';
    }
    function render(c,readonly=false,loading='',loadFailed=false) {
      current(c);
      if(!readonly)startCustom(c);
      if(restorePreview(c)&&!readonly)setDraft(c);
      const groups=groupsOf(c);
      if(readonly){
        const heading=survey?'':'<header class="ab-heading"><div class="ab-heading-title"><h2>Audience</h2></div><p class="muted">'+
          (registered?'Choose which registered cards can see this banner.':'Select the households you want to reach using behavioral and preference-based filters.')+'</p></header>';
        return '<div class="ab-page">'+heading+reviewGroups(c)+'</div>';
      }
      if(registered){
        const waitingForBatches=groups.some(group=>group.cardScope==='batches')&&live.batchStatus?.();
        const usingFilters=groups.some(group=>group.filters?.length||group.exclusions?.length);
        const waitingForFilters=loading&&(usingFilters||!live.batchStatus);
        scheduleLive(c,loadFailed?'Audience options are unavailable.':
          waitingForFilters?'Loading audience options…':waitingForBatches?'Loading batch options…':'');
        return '<div class="ab-page ab-audience ab-combined" data-ab-active><div class="ab-workspace">'+
        '<div class="ab-build">'+
        groups.map((group,index)=>(index?'<div class="ab-or">OR</div>':'')+groupCard(c,group,index,loading)).join('')+loading+'</div>'+
        '<aside class="ab-summary" aria-labelledby="ab-summary-heading"><h3 id="ab-summary-heading">Audience Summary</h3>'+
        '<div data-ab-live-summary aria-live="polite" tabindex="-1">'+summary(c,true)+'</div></aside></div></div>';
      }
      return '<div class="ab-page ab-audience" data-ab-active><div class="ab-workspace">'+
        '<section class="ab-build" aria-label="Audience Selection">'+(survey?'':H.badge('Sample data','neutral'))+
        groups.map((group,index)=>groupCard(c,group,index,loading)).join('')+loading+
        btn('Add Another Audience','ab-add-audience',groups.length>=20||loading?'disabled':'','secondary')+'</section>'+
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
      if(registered){c.audienceSummary=null;cancelLive(state);}
      else if(ids.some(id=>affected.includes(id)))updatePreview(c,ids.filter(id=>!affected.includes(id)));
      state.job=null;
      state.feedback=null;
    }
    function groupIndex(c,el) {
      return groupsOf(c).findIndex(group=>group.id===el.dataset.id);
    }
    function beginAudienceDialog(el) {
      const c=draft(), group=groupsOf(c)[groupIndex(c,el)];
      if(!group||!active(c)||!savedAudiences?.enabled())return;
      return audienceDialog={c,id:group.id,model:current(c)};
    }
    function audienceDialogOpen(session) {
      return audienceDialog===session&&state===session.model&&active(session.c)&&
        session.model.key===H.channel()+'/'+session.c.id&&session.body?.isConnected&&session.body.closest('dialog')?.open;
    }
    function usableTemplate(item) {
      const rules=item.rules;
      return ['all','batches'].includes(rules?.cardScope)&&Array.isArray(rules.batchIds)&&
        [rules.filters,rules.exclusions].every(clauses=>Array.isArray(clauses)&&clauses.every(clause=>Array.isArray(clause)&&
          clause.length&&clause.every(rule=>rule&&Array.isArray(rule.values))))&&
        !groupIssue({...rules,name:item.name,type:'custom'});
    }
    function templateOption(item) {
      const available=usableTemplate(item);
      const description=available?criteria(item.rules):'Check the saved batch or filter settings before using this audience.';
      return '<label class="ab-library-option"><input type="radio" name="saved-audience" data-change="ab-library-pick" value="'+h(item.id)+
        '" aria-label="'+h(item.name)+'"'+(available?'':' disabled')+'><span><strong>'+h(item.name)+'</strong><small>'+h(description)+
        '</small><small>'+h(item.source==='banner'?item.bannerName:'Saved audience')+' · '+h(stamp(item.updatedAt))+'</small></span></label>';
    }
    function showAudienceOptions(session,query='') {
      const {body,options}=session;
      const list=body.querySelector('.ab-library-options');
      const first=list.querySelector('.ab-library-first');
      const more=list.querySelector('.ab-library-more');
      const matching=options.filter(option=>option.textContent.toLowerCase().includes(query));
      const picked=list.querySelector('input:checked');
      if(picked&&!matching.includes(picked.closest('label')))picked.checked=false;
      first.replaceChildren(...matching.slice(0,5),more);
      more.replaceChildren(...matching.slice(5));
      list.hidden=!matching.length;
      list.scrollTop=0;
      body.querySelector('[data-ab-library-empty]').hidden=Boolean(matching.length);
      body.closest('dialog').querySelector('[data-do="ab-library-apply"]').disabled=!list.querySelector('input:checked');
    }
    H.action('ab-library',async el=>{
      const session=beginAudienceDialog(el);
      if(!session)return;
      H.dialog('Use saved audience','<div data-ab-library role="status">Loading saved audiences…</div>',
        btn('Cancel','ab-close','','ghost')+btn('Use audience','ab-library-apply','disabled','primary'));
      session.body=document.querySelector('[data-ab-library]');
      try {
        const rows=await savedAudiences.list();
        if(!audienceDialogOpen(session))return;
        current(draft());
        session.items=rows.filter(item=>item.bannerId!==session.c.id);
        const group=groupsOf(draft()).find(item=>item.id===session.id);
        const replace=group?.filters?.length||group?.batchIds?.length||group?.exclusions?.length||group?.sourceAudience;
        session.body.removeAttribute('role');
        session.body.innerHTML=session.items.length?
          H.pageSearch('Search audiences','ab-library-search')+
          (replace?'<p class="small muted">Applying an audience replaces the current targeting rules.</p>':'')+
          '<div class="ab-library-options" role="region" aria-label="Saved audience results" tabindex="0">'+
          '<div class="ab-library-first"><div class="ab-library-more"></div></div></div>'+
          '<p data-ab-library-empty class="small muted" hidden>No audiences match your search.</p>':
          '<p>No saved audiences in this channel yet.</p>';
        if(session.items.length){
          const template=document.createElement('template');
          template.innerHTML=session.items.map(templateOption).join('');
          session.options=[...template.content.children];
          showAudienceOptions(session);
          session.body.querySelector('input[type="search"]').focus();
        }
      }catch(error){
        if(audienceDialogOpen(session))session.body.innerHTML='<p role="alert">'+h(error.message)+'</p>'+
          btn('Try again','ab-library','data-id="'+h(session.id)+'"','secondary');
      }
    });
    H.action('ab-library-search',el=>{
      showAudienceOptions(audienceDialog,el.value.trim().toLowerCase());
    });
    H.action('ab-library-pick',el=>{
      el.closest('dialog').querySelector('[data-do="ab-library-apply"]').disabled=false;
    });
    H.action('ab-library-apply',()=>{
      const session=audienceDialog;
      if(!session||!audienceDialogOpen(session))return;
      const c=draft(),group=groupsOf(c).find(item=>item.id===session.id);
      const picked=session.body.querySelector('input:checked');
      const item=session.items.find(row=>row.id===picked?.value);
      current(c);
      if(!group||!item||!usableTemplate(item))return;
      const {cardScope,batchIds,filters,exclusions}=structuredClone(item.rules);
      Object.assign(group,{name:item.name,cardScope,batchIds,filters,exclusions,audienceId:item.id});
      delete group.sourceAudience;
      delete group.libraryCandidate;
      invalidate(c,group.id);
      setDraft(c);H.close();H.render();
      document.querySelector('[data-audience-card="'+CSS.escape(group.id)+'"] [data-do="ab-duplicate"]')?.focus({preventScroll:true});
    });
    H.action('ab-duplicate',el=>{
      const c=draft(),group=groupsOf(c)[groupIndex(c,el)];
      if(!group?.audienceId||!savedAudiences?.enabled())return;
      state.templateSaves?.delete(group.id);
      const {audienceId,name,cardScope,batchIds,filters,exclusions}=group;
      group.duplicatePending=structuredClone({audienceId,name,cardScope,batchIds,filters,exclusions});
      delete group.audienceId;
      group.name=name.slice(0,93)+' (copy)';
      invalidate(c,group.id);setDraft(c);H.render();
      document.querySelector('[data-audience-card="'+CSS.escape(group.id)+'"] [data-input="ab-name"]')?.focus();
    });
    H.action('ab-cancel-copy',el=>{
      const c=draft(),group=groupsOf(c)[groupIndex(c,el)];
      if(!group?.duplicatePending||state.templateSaves?.get(group.id)?.pending)return;
      Object.assign(group,group.duplicatePending);
      delete group.duplicatePending;
      onCopyResolved?.(c,issueText.copy);
      invalidate(c,group.id);setDraft(c);H.render();
    });
    H.action('ab-template-save',async el=>{
      const c=draft(),group=groupsOf(c)[groupIndex(c,el)];
      if(!group||!active(c)||!savedAudiences?.enabled())return;
      const model=current(c);
      if(!registered||groupIssue(group))return;
      const saves=model.templateSaves??=new Map();
      let request=saves.get(group.id);
      if(request?.pending)return;
      const {cardScope,batchIds,filters,exclusions}=group;
      const data={name:group.name.trim(),cardScope,batchIds,filters,exclusions};
      const key=JSON.stringify(data);
      if(request?.key!==key){
        request={key,id:crypto.randomUUID(),pending:false};
        saves.set(group.id,request);
      }
      const stillCurrent=()=>state===model&&active(c)&&model.key===H.channel()+'/'+c.id&&Boolean(liveSurface());
      request.pending=true;
      el.disabled=true;
      el.setAttribute('aria-busy','true');
      try {
        const saved=await savedAudiences.save({id:request.id,...data});
        if(stillCurrent()){
          const latest=draft(),target=groupsOf(latest).find(item=>item.id===group.id);
          if(target && JSON.stringify({name:target.name.trim(),cardScope:target.cardScope,batchIds:target.batchIds,
            filters:target.filters,exclusions:target.exclusions})===key){
            Object.assign(target,{name:saved.name,audienceId:saved.id});
            delete target.sourceAudience;
            delete target.libraryCandidate;
            delete target.duplicatePending;
            onCopyResolved?.(latest,issueText.copy);
            setDraft(latest);H.render();
            H.toast('Audience saved to library. Select Save draft to apply it to this activity.');
          }else H.toast('Audience saved to library.');
        }
      }catch(error){
        if(stillCurrent())H.toast('Could not save audience.',error.message);
      }finally{
        request.pending=false;
        if(stillCurrent()){
          const updated=groupsOf(draft()).find(item=>item.id===group.id);
          const button=document.querySelector('[data-do="ab-template-save"][data-id="'+CSS.escape(group.id)+'"]');
          if(button&&updated){
            button.disabled=Boolean(groupIssue(updated));
            button.removeAttribute('aria-busy');
          }
        }
      }
    });
    const ruleSide=el=>el.closest?.('[data-rule-side]')?.dataset.ruleSide||el.dataset.side||'filters';
    function focusRule(target) {
      const {id,clause,rule,key}=target.dataset;
      const fields=document.querySelectorAll('#content [data-change="ab-rule"]');
      [...fields].find(el=>el.dataset.id===id&&el.dataset.clause===clause&&
        el.dataset.rule===rule&&el.dataset.key===key&&ruleSide(el)===ruleSide(target)&&(target.type!=='checkbox'||el.value===target.value))?.focus({preventScroll:true});
    }
    function cancelLive(model) {
      const request=model.liveRequest;
      if(!request)return;
      model.liveRequest=null;
      clearTimeout(request.timer);
      request.controller.abort();
    }
    function updateLiveSummary(c) {
      const surface=liveSurface();
      if(!surface)return;
      surface.innerHTML=summary(c,true);
      onLiveUpdate?.(c);
    }
    function scheduleLive(c,loading='') {
      const model=state,groups=groupsOf(c);
      const issues=loading?[]:groups.map(group=>[group.id,groupIssue(group)]).filter(([,issue])=>issue);
      model.checked=new Set(issues.filter(([,issue])=>issue!=='name').map(([id])=>id));
      model.liveIssue=loading||(issues.length?issueText[issues[0][1]]:'');
      if(loading||issues.length||!groups.length){cancelLive(model);return;}
      // Names and creative destinations do not affect the set of matching cards.
      const key=JSON.stringify(groups.map(({id,type,cardScope,batchIds,filters,exclusions,pilotSn})=>[id,type,cardScope,batchIds,filters,exclusions,pilotSn]));
      if(model.liveRequest?.key===key&&active(model.liveRequest.owner))return;
      cancelLive(model);
      const request={key,owner:c,pending:true,controller:new AbortController()};
      model.liveRequest=request;
      const stillCurrent=()=>state===model&&model.liveRequest===request&&active(c)&&Boolean(liveSurface());
      const run=async()=>{
        if(!stillCurrent())return;
        let retry=false;
        try {
          const currentDraft=draft();
          const requestedGroups=groupsOf(currentDraft);
          const report=await live.preview(requestedGroups,request.controller.signal,model.snapshot);
          if(!stillCurrent())return;
          if(report?.pending){
            request.preparing=true;
            retry=true;
            request.timer=setTimeout(run,5000);
            return;
          }
          const validCount=Number.isInteger(report?.unique)&&report.unique>=0;
          const needsLogin=report?.unique===null&&report.groups?.some(group=>group.requiresLogin===true);
          if((!validCount&&!needsLogin)||!matchesResult(requestedGroups,report)){
            throw Error('Invalid audience count.');
          }
          const updated=draft();
          if(Number.isInteger(report.snapshotId))model.snapshot=report.snapshotId;
          updated.audienceSummary=report;
          setDraft(updated);
        }catch{
          if(stillCurrent())request.error=true;
        }finally{
          if(stillCurrent()){
            request.pending=retry;
            updateLiveSummary(draft());
          }
        }
      };
      request.timer=setTimeout(run,model.liveEntered?180:0);
      model.liveEntered=true;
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
        updatePreview(latest,[...previewIds(latest),id]);
        setDraft(latest);
      }catch(error){
        if(state!==model||model.job!==job)return;
        model.feedback={id,message:(id&&error.message)||'Preview failed. Try again.'};
      }finally{if(model.job===job)model.job=null;}
      if(document.querySelector('.ab-audience'))H.render();
    }
    H.action('ab-name',el=>{
      const c=draft(), index=groupIndex(c,el), group=groupsOf(c)[index];
      group.name=el.value;
      setDraft(c);
      onNameChange?.(c,group);
      const name=audienceName(group,index);
      const card=el.closest('[data-audience-card]');
      card.setAttribute('aria-label',name);
      if(el.value.trim())el.removeAttribute('aria-invalid');
      if(el.getAttribute('aria-describedby')==='mx-banner-validation'&&!nameConflict?.(c,group))el.removeAttribute('aria-describedby');
      if(registered&&liveSurface()){
        const save=card.querySelector('[data-do="ab-template-save"]');
        if(save)save.disabled=Boolean(groupIssue(group)||state.templateSaves?.get(group.id)?.pending);
        scheduleLive(c);
        updateLiveSummary(c);
      }
    });
    H.action('ab-add-audience',()=>{
      const c=draft(),groups=groupsOf(c);
      if(groups.length>=20)return;
      const group=createGroup(c);
      groups.push(group);
      invalidate(c,group.id);
      setDraft(c);H.render();
      document.querySelector('[data-audience-card="'+CSS.escape(group.id)+'"] [data-input="ab-name"]')?.focus();
    });
    H.action('ab-scope',el=>{
      const c=draft(),group=groupsOf(c)[groupIndex(c,el)];
      if(group.cardScope===el.value)return;
      group.cardScope=el.value;
      group.batchIds=[];
      invalidate(c,group.id);
      setDraft(c);H.render();
      document.querySelector('[data-change="ab-scope"][data-id="'+CSS.escape(group.id)+'"]')?.focus({preventScroll:true});
    });
    H.action('ab-batch',el=>{
      const c=draft(),group=groupsOf(c)[groupIndex(c,el)];
      group.batchIds=el.checked?[...new Set([...group.batchIds,el.value])]:group.batchIds.filter(id=>id!==el.value);
      invalidate(c,group.id);
      setDraft(c);H.render();
      document.querySelector('[data-change="ab-batch"][data-id="'+CSS.escape(group.id)+'"][value="'+CSS.escape(el.value)+'"]')?.focus({preventScroll:true});
    });
    H.action('ab-add-clause',el=>{
      const c=draft(),group=groupsOf(c)[groupIndex(c,el)];
      const side=ruleSide(el),clauses=group[side];
      if(clauses.length>=8)return;
      clauses.push([emptyRule()]);
      invalidate(c,group.id);
      setDraft(c);H.render();
      focusRule({dataset:{id:group.id,side,clause:String(clauses.length-1),rule:'0',key:'filter'}});
    });
    H.action('ab-rule',el=>{
      const c=draft(), index=groupIndex(c,el);
      const {clause,rule,key}=el.dataset;
      const target=groupsOf(c)[index][ruleSide(el)][Number(clause)][Number(rule)];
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
      const side=ruleSide(el),clauses=group[side]||=[];
      if(!clauses.length)clauses.push([]);
      const clauseIndex=Number(el.dataset.clause??clauses.length-1),clause=clauses[clauseIndex];
      if(!clause||clause.length>=(registered?15:12))return;
      if(registered&&!group.cardScope)Object.assign(group,{cardScope:'all',batchIds:[]});
      clause.push(emptyRule());
      invalidate(c,group.id);
      setDraft(c);H.render();
      focusRule({dataset:{id:group.id,side,clause:String(clauseIndex),rule:String(clause.length-1),key:'filter'}});
    });
    H.action('ab-remove-rule',el=>{
      const c=draft(), index=groupIndex(c,el);
      const {clause,rule}=el.dataset;
      const group=groupsOf(c)[index],clauses=group[ruleSide(el)];
      clauses[Number(clause)].splice(Number(rule),1);
      if(!clauses[Number(clause)].length)clauses.splice(Number(clause),1);
      if(registered&&!clauses.length&&!group.cardScope)Object.assign(group,{cardScope:'all',batchIds:[]});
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
    H.action('ab-live-retry',()=>{
      const c=draft();
      cancelLive(current(c));
      scheduleLive(c);
      const surface=liveSurface();
      updateLiveSummary(c);
      surface?.focus({preventScroll:true});
    });
    H.action('ab-delete',el=>{
      const c=draft(), index=groupIndex(c,el);
      const group=groupsOf(c)[index];
      if(!group)return;
      const detail=survey?' from this survey?':group.experience?' and its saved destination from this draft?':' from this draft?';
      H.dialog('Remove Audience?','<p>Remove '+h(audienceName(group,index))+detail+'</p>',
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

    function matchesResult(groups,report) {
      return groups.length>0&&groups.length===report?.groups?.length&&
        groups.every((group,index)=>group.id===report.groups[index].id&&!report.groups[index].error);
    }
    function usable(c) {
      selectSource(c);
      restorePreview(c);
      const groups=groupsOf(c);
      if(registered&&state?.key===H.channel()+'/'+c.id&&(state.liveRequest?.pending||state.liveRequest?.error))return false;
      return matchesResult(groups,c.audienceSummary)&&groups.every(group=>!group.duplicatePending&&!groupIssue(group));
    }
    function reviewSegments(c,showLegacyDestinations=false) {
      return '<ul class="ab-review-segments">'+groupsOf(c).map((group,index)=>{
        const exp=group.experience||{};
        const destination=exp.destinationType==='product'?products.find(row=>row.id===exp.productId)?.title||exp.productTitle:exp.url;
        const differentDestination=exp.destinationType==='product'?exp.productId!==c.productId:exp.url!==c.bannerUrl;
        const legacy=showLegacyDestinations&&differentDestination&&destination;
        const result=resultFor(c,group.id);
        return '<li><div><strong>'+h(audienceName(group,index))+'</strong><small>'+h(criteria(group)||'No saved conditions')+'</small>'+
          (missingMember(group)&&savedAudiences?.enabled()?btn('Edit audience','mx-fix-audience','data-id="'+h(group.id)+'"','ghost'):'')+
          (legacy?'<small>'+h(legacy)+'</small>':'')+
          (result?.error?'<small>'+h(result.error)+'</small>':'')+'</div>'+
          (registered?'':'<dl class="ab-review-counts">'+metric('Matching',count(result?.error?null:result?.matching))+
          metric('Final',count(result?.error?null:result?.final))+'</dl>')+'</li>';
      }).join('')+'</ul>';
    }
    function reviewGroups(c) {
      return registered?panel('Targeting rules',summary(c)+reviewSegments(c,true)):panel('Audience Segments',reviewSegments(c,true));
    }
    function reviewContent(c,{readonly=false,showPreviewProgress=false}={}) {
      selectSource(c);
      restorePreview(c);
      const issues=readonly?[]:[destinationError(c)].filter(Boolean);
      return '<div class="ab-review-reach">'+summary(c,showPreviewProgress)+'</div>'+
        '<h3 class="ab-review-heading">'+(registered?'Targeting rules':'Audience Segments')+'</h3>'+reviewSegments(c,readonly)+
        (issues.length?'<ul class="mx-issues">'+issues.map(issue=>'<li>'+h(issue)+'</li>').join('')+'</ul>':'');
    }
    function publishCheck(c) {
      const issues=[destinationError(c)].filter(Boolean);
      if(!usable(c))issues.unshift(registered?'Complete the audience and wait for the match count.':'Preview each audience before continuing.');
      return [!issues.length,issues.join(' ')];
    }
    return {render,reviewContent,usable,publishCheck,sampleNotice,startCustom,pendingCopyIssue,configurationIssue};
  };
})();
