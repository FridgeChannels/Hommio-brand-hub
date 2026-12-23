(() => {
  'use strict';
  const H = window.Hub, {h, badge, button, link} = H;
  const base = '/brand/resources/', route = base + 'points';
  const hostedPoints=typeof document!=='undefined'&&new URL(document.baseURI).pathname==='/brand-ui-assets/';
  const hommio = 'Hommio points', loyalty = 'Loyalty points';
  const groups = {
    'General Actions':['open_card','first_nfc_tap','monthly_nfc_goal'],
    Conversion:['click_recommended_product','purchase_cta_click','purchase_completed','claim_coupon'],
    Utility:['add_shopping_item','complete_survey','complete_recipe','connect_shopify']
  };
  const actionKeys = new Set(Object.values(groups).flat());
  const earningDescriptions = {
    open_card:'Once per card per day. First magnet tap takes priority when it applies.',
    first_nfc_tap:'First recorded opening of a card',
    monthly_nfc_goal:'Four recorded openings in December 2026. From January 2027, open on four different days each month.',
    click_recommended_product:'Once per recommended product per card per day',
    claim_coupon:'When the card receives a new coupon',
    add_shopping_item:'Each item name earns points at most once per day per card, even after removal and re-adding.',
    purchase_cta_click:'Once per product per card per day',
    purchase_completed:'Paid order for an eligible Shopify product from this magnet. Once per order, with points reversed after cancellation or an ineligible refund.',
    complete_recipe:'Five seconds on a recipe, once per recipe per card',
    connect_shopify:'First successful shopper connection per card',
  };
  const tokiSyncLabels = {
    drift:'Out of sync',unknown:'Could not verify',ready:'Synced with Toki',pending:'Waiting for Toki sync',syncing:'Syncing with Toki',retry:'Toki sync will retry',
    verify:'Checking the previous Toki update',
    unsupported:'Check survey rewards. The maximum points must be a multiple of the points per completed survey.',
  };
  const byId = id => document.getElementById(id);
  const inputValue = id => byId(id).value.trim();
  const error = (id,message) => {
    const node = byId(id);
    node.hidden = false;
    node.textContent = message;
    node.focus();
  };
  const errors = id => '<p id="'+id+'" class="res-error" role="alert" tabindex="-1" hidden></p>';
  const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
  const whole = value => /^\d+$/.test(String(value)) && Number.isSafeInteger(Number(value));
  const numeric = value => value === '' ? null : whole(value) ? Number(value) : value;
  const amount = (id,value,label,attrs='',type='number') =>
    '<input type="'+type+'" id="'+h(id)+'" value="'+h(value??'')+'" aria-label="'+h(label)+'" '+(type==='number'?'min="0" step="1" ':'')+attrs+'>';
  const field = (label,control) => '<label class="field res-field"><span>'+h(label)+'</span>'+control+'</label>';
  const closeButton = () => button('Cancel','shell-close');
  const openDrawer = (title,body,footer) => {
    H.drawer(title,body,footer);
    byId('overlay').classList.add('points-drawer');
  };
  const settingLabel = mode => mode===loyalty ? 'Integrated Loyalty' : 'Hommio Points';
  const activeSurveys = () => H.resources('surveys').filter(H.surveyIsActive);
  const isSurvey = row => row.actionKey === 'complete_survey';
  const canUseTiers = () => H.connected('shopify') && H.connected('toki');
  const levels = () => H.get('membership-tiers',[]);
  const findAction = id => draft.actions.find(row=>row.id===id);
  const pointCoupons=()=>hostedPoints&&H.ctx.path===route?(livePoints?.coupons||[]).map(coupon=>({
    ...coupon,name:coupon.title,source:'Shopify',inventory:null,expires:window.WorkspaceTime.displayDay(coupon.endsAt),
  })):H.pointsCoupons();
  const findCoupon = (id,coupons=pointCoupons()) => coupons.find(row=>row.id===id);
  const availability = coupon => {
    if(!coupon)return 'Coupon unavailable';
    if(!hostedPoints)return H.pointsCouponAvailability(coupon);
    if(coupon.enabled!==true)return 'Coupon disabled';
    if(coupon.endsAt&&Date.parse(coupon.endsAt)<=Date.now())return 'Expired';
    if(coupon.startsAt&&Date.parse(coupon.startsAt)>Date.now())return 'Upcoming';
    return 'Available';
  };
  const unlockCopy = 'Reaching the threshold unlocks this coupon. Points stay in your balance.';
  const programDescriptions = {
    [hommio]:'Hommio manages household balances, earning rules and point transactions.',
    [loyalty]:'Use your loyalty provider to manage household points and rewards.'
  };
  let snapshot, initial, draft;
  let livePoints;
  let liveCanEdit=false;
  let pointReadError='';
  let couponReadError='';
  let editingTab, savingRules=false, leaveEditor;
  let savedTab;
  let surveyRewards, surveyRewardsRead, surveyRewardsOpen=false, surveyRewardsError='', requestedSurvey, focusSurvey=false;
  let surveySyncTimer;
  const tokiBound=()=>hostedPoints && livePoints?.tokiConnected===true;
  const tokiProgram=()=>tokiBound() || (hostedPoints && livePoints?.balanceSource==='toki');
  const directRedemptionRules=()=>hostedPoints && Boolean(livePoints) && !tokiProgram();
  const directEarningRules=()=>hostedPoints && Boolean(livePoints);
  const directEditor=tab=>tab==='earning'?directEarningRules():directRedemptionRules();
  const selectedTab=query=>!tokiProgram()&&query?.get('tab')==='redemption'?'redemption':'earning';
  const canEditThreshold=rule=>liveCanEdit && rule?.enabled && rule.writable;

  function redemptionRules() {
    if(tokiProgram())return [];
    const now=Date.now();
    return pointCoupons().flatMap(coupon=>{
      if(!H.couponUI.redemptionEligible(coupon,now))return [];
      const rule=H.couponUI.pointThreshold(coupon);
      return [{couponId:coupon.id,requiredPoints:rule?.points??null,enabled:true,
        writable:false}];
    });
  }

  function readSettings() {
    if(hostedPoints&&H.ctx.path===route&&livePoints)return {
      'points-mode':livePoints.balanceSource==='toki'?loyalty:hommio,
      // Keep saved purchase rules out of the editor until purchase attribution is available.
      'resource-points':(livePoints.actions??[]).filter(action=>action.key!=='first_subscription'&&action.key!=='purchase_completed')
        .map(action=>({id:action.key,actionKey:action.key,name:action.label,value:action.points,
        enabled:action.enabled,configured:action.configured,tokiSync:action.tokiSync??null,maxCompletionsPerDay:action.maxCompletionsPerDay??null,writable:action.writable&&(liveCanEdit||!H.readWorkspaceAccount),unavailableReason:action.unavailableReason,mockFields:[]})),
      'action-caps':Object.fromEntries((livePoints.actions??[]).map(action=>[action.key,{cap:action.maxPoints}])),
      'survey-earning':{scope:'all',surveyIds:[],overrides:{}},
      'coupon-unlocks':redemptionRules(),
    };
    const saved = H.get('points-settings',{});
    return {...saved,
      'resource-points':H.get('resource-points',null),
      'action-caps':H.get('action-caps',{}),
      'points-mode':H.get('points-mode',hommio),
      'points-reward':H.get('points-reward',null)};
  }

  function storedRules(saved) {
    if(Array.isArray(saved['coupon-unlocks'])) return saved['coupon-unlocks'];
    const coupons = pointCoupons();
    const rules = coupons.flatMap(coupon=>{
      const condition = /^(\d+)\s+points?$/i.exec(coupon.condition?.trim()||'')?.[1];
      const value = coupon.unlocks?.find(rule=>rule.conditionKey==='points' && rule.audience==='everyone')?.points ?? coupon.points ?? condition;
      return whole(value) ? [{couponId:coupon.id,requiredPoints:Number(value),enabled:true}] : [];
    });
    const legacyId = saved['points-reward'];
    if(legacyId && !rules.some(rule=>rule.couponId===legacyId))
      rules.push({couponId:legacyId,requiredPoints:null,enabled:false});
    return rules;
  }

  H.pointsCouponRules = () => storedRules(readSettings());
  H.pointsCouponRule = id => H.pointsCouponRules().find(rule=>rule.couponId===id);

  function surveySettings(saved, surveys=H.resources('surveys')) {
    return saved['survey-earning'] ?? {
      scope:'all', surveyIds:[],
      overrides:Object.fromEntries(surveys.filter(row=>whole(row.points)).map(row=>[row.id,Number(row.points)]))
    };
  }

  H.pointsSurveySummary = row => {
    const saved = readSettings();
    if(saved['points-mode']===loyalty && !hostedPoints) return 'Managed by Toki';
    const rule = H.resources('points').find(isSurvey);
    if(!rule?.enabled) return 'Survey earning is disabled';
    const scope = surveySettings(saved);
    if(!H.surveyIsActive(row) || scope.scope==='selected' && !scope.surveyIds.includes(row.id)) return 'Outside the earning scope';
    const points = scope.overrides[row.id] ?? rule.value;
    return points+' per completion'+(row.maxPoints!=null?' · '+row.maxPoints+' points per card':'');
  };

  function loadDraft() {
    const saved = readSettings();
    if(draft && same(saved,snapshot)) return;
    snapshot = saved;
    initial = {
      mode:saved['points-mode']===loyalty ? loyalty : hommio,
      actions:(hostedPoints?saved['resource-points']:H.resources('points')).map(row=>({...row,maxCompletionsPerDay:row.maxCompletionsPerDay??null})),
      caps:saved['action-caps'], rules:storedRules(saved), survey:surveySettings(saved), surveyRewards:surveyRewardDrafts()
    };
    draft = structuredClone(initial);
  }

  const dirty = () => !same(draft,initial);
  const providerSettingsPath = provider => '/brand/settings/integrations?provider='+provider+'&returnTo='+encodeURIComponent(route);
  const tokiConnectionReady = () => hostedPoints && draft.mode===loyalty && livePoints?.tokiConnected && !livePoints.needsReconnect && livePoints.shopifyConnected;
  function updateStatus() {
    const status = byId('points-status');
    if(!status || !draft) return;
    if(directRedemptionRules())return updateRuleEditor();
    if(hostedPoints){
      const direct=directEditor(selectedTab(H.ctx.query));
      const pending=dirty();
      const configured=initial.rules.length>0 || initial.actions.some(row=>
        row.enabled || row.value!=null || row.maxCompletionsPerDay!=null || initial.caps[row.id]?.cap!=null);
      const configurationStatus=badge(pending?(direct?'Unsaved changes':'Changes pending publication'):configured?'Saved configuration':'No rules configured');
      const providerStatus=livePoints?.needsReconnect?link('Reconnect Toki','/brand/settings/integrations/toki'):tokiBound()?H.providerConnectedLink('Toki',providerSettingsPath('toki')):'';
      status.innerHTML=providerStatus+(!providerStatus||pending?configurationStatus:'');
      if(draft.mode===loyalty&&livePoints?.eventsToReview>0){
        const count=livePoints.eventsToReview;
        status.append(document.createTextNode(' · '+count+' earning '+(count===1?'event needs':'events need')+' review because Toki could not apply the configured limit.'));
      }
      if(direct)return updateRuleEditor();
      byId('points-save-bar')?.toggleAttribute('hidden',!pending);
      for(const id of ['points-discard','points-save'])byId(id).disabled=!pending;
      byId('res-points-error').hidden=true;
      return;
    }
    const missing = draft.mode===loyalty && !canUseTiers();
    const content = dirty()
      ? badge('Unsaved changes')+(missing ? ' '+badge('Integration needs attention') : '')
      : badge(missing?'Integration needs attention':'Published');
    if(status.innerHTML!==content) status.innerHTML = content;
    for(const id of ['points-discard','points-save']) byId(id).disabled = !dirty();
    byId('res-points-error').hidden = true;
  }

  function programChoice(mode) {
    const label = settingLabel(mode);
    const logo = H.providerLogo?.(mode===loyalty?'toki':'hommio')||'';
    return '<label class="points-program-choice"><input type="radio" name="points-program" value="'+h(mode)+'" aria-label="'+label+'" data-change="points-program" '+(draft.mode===mode?'checked':'')+
      '><span><strong class="points-program-label">'+logo+label+'</strong><small>'+h(programDescriptions[mode])+'</small></span></label>';
  }

  function pointProgram() {
    return '<div class="points-program-options" role="radiogroup" aria-label="Points Program">'+programChoice(hommio)+programChoice(loyalty)+'</div>';
  }

  function providerDetails() {
    if(draft.mode!==loyalty || tokiConnectionReady()) return '';
    const reconnect = hostedPoints && livePoints.needsReconnect;
    const toki = hostedPoints?livePoints.tokiConnected:H.connected('toki'), shopify = hostedPoints?livePoints.shopifyConnected:H.connected('shopify');
    const connection = (provider,label) => link(label,providerSettingsPath(provider),{provider});
    return '<div class="points-provider"><div><strong>'+H.providerText('Toki')+'</strong> '+badge(reconnect?'Needs attention':toki?'Connected':'Disconnected')+' '+
      (hostedPoints?'':H.mockTag('Sample integration status.'))+'</div><p>'+ H.providerText(shopify
        ? 'Members are matched by their signed-in Shopify account.'
        : 'Connect Shopify to identify signed-in members.')+'</p><div class="points-buttons">'+
      connection('toki',reconnect?'Reconnect Toki':toki?'Manage Toki connection':'Connect Toki')+(!shopify?connection('shopify','Connect Shopify'):'')+'</div></div>';
  }

  function section(title, body, id='') {
    return '<section class="panel points-section"><div class="panel-head"><h2>'+title+'</h2></div><div class="panel-body" '+(id?'id="'+id+'"':'')+'>'+body+'</div></section>';
  }

  function surveyScopeText() {
    if(draft.survey.scope==='all') return 'All active surveys';
    const selected = activeSurveys().filter(row=>draft.survey.surveyIds.includes(row.id)).length;
    return selected+' active '+(selected===1?'survey':'surveys')+' selected';
  }

  function earningHint(key){
    const label=earningDescriptions[key]||'';
    const time=window.WorkspaceTime;
    if(!time?.startOfDay||!['open_card','click_recommended_product','add_shopping_item','purchase_cta_click'].includes(key))return label;
    const reset=time.startOfDay(time.addDays(time.day(Date.now()),1));
    return label.replace(/[.]?$/,'.')+' Next reset in your time: '+time.formatDisplay(reset)+'.';
  }
  function actionSummary(row) {
    if(hostedPoints){
      if(draft.mode===loyalty&&row.actionKey==='claim_coupon')return 'Managed by Toki';
      if(!row.writable)return row.unavailableReason || (row.actionKey==='add_shopping_item'?'Publishing is unavailable':'Automatic earning is unavailable for this action');
      const cap=draft.caps[row.id]?.cap;
      if(draft.mode===loyalty){
        if(row.actionKey==='first_nfc_tap')return 'First recorded opening by a signed-in member';
        return earningHint(row.actionKey).replaceAll('per card','per member');
      }
      return [earningHint(row.actionKey),cap==null?null:cap+' points max per card'].filter(Boolean).join(' · ');
    }
    if(isSurvey(row)) return surveyScopeText();
    const count = draft.caps[row.id]?.tiers?.length;
    return count && canUseTiers() ? count+(count===1?' tier rule':' tier rules') : '';
  }

  function fixedActionFrequency(key) {
    if(key==='open_card')return '1';
    if(key==='monthly_nfc_goal')return 'Once per month';
    if(key==='connect_shopify'||key==='first_nfc_tap')return draft.mode===loyalty?'Once per member':'Once per card';
    return null;
  }

  function dailyLimitLabel(key,count) {
    if(key==='add_shopping_item'){
      const times=count==null||count===1?'Once':count+' times';
      return times+' per day, per '+(draft.mode===loyalty?'member':'magnet');
    }
    if(key==='complete_recipe'){
      const perRecipe='Once per recipe, per '+(draft.mode===loyalty?'member':'magnet');
      return count==null?perRecipe:count+(count===1?' time per day':' times per day')+' · '+perRecipe;
    }
    return count==null?'No limit':count+(count===1?' time per day':' times per day');
  }

  function actionSyncStatus(row) {
    const label=hostedPoints&&draft.mode===loyalty&&tokiSyncLabels[row.tokiSync];
    return label?'<small>'+h(label)+'</small>':'';
  }

  const surveyPointsHelp = 'Set how many points each survey awards for an eligible submission.';
  function surveyPointsLink() {
    return button('Manage survey rewards','points-survey-rewards',{variant:'ghost',
      attrs:{id:'points-survey-toggle','aria-controls':'points-survey-rewards','aria-expanded':String(surveyRewardsOpen)}});
  }

  const surveyRewardDrafts = () => (surveyRewards??[]).map(row=>({
    ...row,points:row.points>0?row.points:null,maxPoints:row.points>0?row.maxPoints??null:null,
  }));
  const canEditEarning = () => draft.actions.some(row=>row.writable);
  const surveyEditorOpen = () => surveyRewardsOpen&&liveCanEdit&&selectedTab(H.ctx.query)==='earning'&&
    draft?.surveyRewards.some(row=>row.editable);
  const editorTab = () => editingTab||(surveyEditorOpen()?'earning':undefined);

  function surveyRewardSyncStatus(row){
    const status=row.tokiSync;
    if(row.phase==='Paused'){
      if(status==='ready')return row.tokiEnabled===false
        ? (row.tokiMapped?'Rewards paused in Toki':'Rewards paused') : 'Pause not confirmed in Toki';
      if(status==='pending'||status==='syncing')return 'Pausing in Toki';
      if(!status&&tokiBound())return 'Rewards paused';
    }
    if(row.phase==='Active'){
      if(status==='ready'&&row.tokiEnabled===false)return 'Rewards not active in Toki';
      if(row.tokiMapped&&(status==='pending'||status==='syncing'))return 'Syncing active rewards with Toki';
    }
    return tokiSyncLabels[status]||(!tokiBound()?'Toki connection needed':
      row.phase==='Draft'||row.phase==='Unscheduled'?'Syncs after publication':'Waiting for Toki sync');
  }

  function surveyRewardRow(row) {
    const attrs='data-input="points-survey-reward" data-id="'+h(row.id)+'"';
    const editing=surveyRewardsOpen&&row.editable&&liveCanEdit;
    const rewarded=row.points>0;
    const status=draft.mode===loyalty&&rewarded?surveyRewardSyncStatus(row):'';
    const pointInput=(field,label)=>amount('survey-reward-'+field+'-'+row.id,row[field],label+' for '+row.title,
      attrs+' data-field="'+field+'"'+(field==='maxPoints'?' placeholder="No limit"'+(!rewarded?' disabled':''):' placeholder="No reward"'));
    const points=editing?pointInput('points','Points per submission'):rewarded?h(row.points)+' pts':'No reward';
    const cap=editing?pointInput('maxPoints','Maximum points per magnet'):rewarded&&row.maxPoints!=null?h(row.maxPoints)+' pts':'—';
    const reason=!row.editable?(row.phase==='Ended'?'Survey has ended':'Submissions recorded'):
      !liveCanEdit?'Editing unavailable':'';
    const name=link(row.title,base+'surveys/'+encodeURIComponent(row.id),{variant:'link'});
    return '<tr id="points-survey-'+h(row.id)+'" tabindex="-1"><th scope="row">'+name+'</th>'+
      '<td>'+h(row.phase)+(reason?'<small>Read only · '+h(reason)+'</small>':'')+(status?'<small>'+h(status)+'</small>':'')+'</td><td>'+points+'</td><td>'+cap+'</td></tr>';
  }

  function surveyRewardsPanel() {
    const start='<section id="points-survey-rewards" class="points-survey-rewards" aria-labelledby="points-survey-heading"';
    if(!surveyRewardsOpen&&!surveyRewards)return start+' hidden></section>';
    let body;
    if(surveyRewardsError)body='<p role="alert">'+h(surveyRewardsError)+'</p>'+button('Try again','points-retry-survey-rewards');
    else if(!surveyRewards)body='<p id="points-survey-loading" role="status">Loading survey rewards…</p>';
    else if(!surveyRewards.length)body='<p>No surveys yet.</p>'+link('Open Survey',base+'surveys');
    else body='<div class="table-scroll" role="region" tabindex="0" aria-label="Survey reward table"><table class="data-table" aria-label="Survey rewards"><thead><tr>'+H.columnHeaders([
      ['Survey','The saved survey that can award points.'],['Status','The survey lifecycle and, when applicable, its Toki sync status.'],
      ['Points per submission','Points awarded for one eligible survey submission.'],
      ['Maximum points per magnet','Optional total points that one magnet can earn from this survey.'],
    ])+'</tr></thead><tbody>'+draft.surveyRewards.map(surveyRewardRow).join('')+'</tbody></table></div>';
    return start+(surveyRewardsOpen?'':' hidden')+'><div class="points-rule-intro">'+
      '<h3 id="points-survey-heading" tabindex="-1">Survey rewards</h3>'+
      (surveyEditorOpen()?'<p class="muted">Leave points blank for no reward.</p>':'')+'</div>'+body+'</section>';
  }

  function syncCell(row) {
    if(!tokiConnectionReady())return 'Reconnect required';
    if(row.tokiSync==='retry'&&row.writable&&!editingTab){
      return 'Sync failed '+button('Retry','points-sync-retry',{variant:'link',attrs:{'data-key':row.actionKey}});
    }
    return h(tokiSyncLabels[row.tokiSync]||(row.enabled?'Awaiting sync':'—'));
  }

  // An external match is evidence about the store, never an editable Hommio setting.
  function storeActivity(row) {
    if (!tokiProgram() || row.configured!==false || row.tokiSync || editingTab) return null;
    const limits={monthly_nfc_goal:'perMonth',first_nfc_tap:'once',connect_shopify:'once',
      open_card:'perDay',add_shopping_item:'perDay'};
    const candidates=livePoints?.storeActivities?.filter(activity=>
      activity.name===row.name && activity.limit===limits[row.actionKey]);
    return candidates?.length===1?candidates[0]:null;
  }
  async function compareStoreRules(points, pending) {
    if(!points?.tokiConnected || points.needsReconnect || !points.actions?.some(a=>a.configured===false))return;
    const current=(points.lookup||0)+1;
    points.lookup=current;
    const data=await (pending || readPoints('toki-activities').catch(()=>null));
    if(points!==livePoints||current!==points.lookup)return;
    points.storeActivities=Array.isArray(data?.activities)?data.activities:null;
    const table=byId('points-earning');
    if(!editingTab&&table&&draft)table.innerHTML=providerDetails()+earningRules();
  }

  H.action('points-review-activity',el=>{
    const row=findAction(el.dataset.key);
    const activity=row&&storeActivity(row);
    if(!activity||!tokiConnectionReady())return;
    const frequency={once:'Once per member',perDay:'Once per day',perMonth:'Once per month'};
    H.dialog('Review Toki activity','<div class="stack"><strong>'+h(activity.name)+'</strong>'+
      '<div class="points-buttons">'+badge('Active in Toki')+'<span>+'+h(activity.points)+' pts</span>'+
      '<span>'+frequency[activity.limit]+'</span></div><strong>Managed by Toki</strong>'+
      '<p>Hommio cannot manage this activity until its link to this rule is verified.</p></div>',
      button('Done','shell-close')+link('Open Toki settings','/brand/settings/integrations/toki',{variant:'primary'}));
  });

  function directActionRow(row) {
    const survey=isSurvey(row);
    const editing=!survey&&editingTab==='earning'&&row.writable;
    const summary=survey?surveyPointsHelp:actionSummary(row);
    const name=h(row.name);
    const info=summary?'<button type="button" class="column-help" aria-label="About '+name+'" aria-description="'+h(summary)+'">'+H.icon('info',13)+'</button>':'';
    const external=/managed (?:in|by) toki/i.test(summary);
    const observed=storeActivity(row);
    const checking=tokiConnectionReady()&&!editingTab&&row.configured===false&&livePoints?.lookup&&livePoints.storeActivities===undefined;
    const status=observed?'Active in Toki':checking?'Checking Toki…':editing?'<input class="points-switch" type="checkbox" role="switch" aria-label="Enable '+name+'" data-input="points-action" data-id="'+h(row.id)+'" data-field="enabled"'+(row.enabled?' checked':'')+'>':
      survey?'Per survey':external?'Managed by Toki':tokiProgram()&&row.configured===false?'Not configured':'<span class="points-rule-indicator'+(row.enabled?' active':'')+'">'+(row.enabled?'Active':'Inactive')+'</span>';
    const input=(field,label,placeholder='')=>amount('res-'+field+'-'+row.id,row[field],label+' for '+row.name,
      'data-input="points-action" data-id="'+h(row.id)+'" data-field="'+field+'"'+(!row.enabled?' disabled':'')+placeholder);
    const points=observed?'+'+h(observed.points)+' pts':survey?surveyPointsLink():editing?input('value','Points'):external?
      link('Toki settings',providerSettingsPath('toki'),{variant:'link'}):row.value==null?'—':'+'+h(row.value);
    const fixed=fixedActionFrequency(row.actionKey);
    const shopping=row.actionKey==='add_shopping_item';
    const limit=survey?'Per eligible completion':external?'—':fixed==='1'?'Once per day':fixed||
      (editing?'<span class="points-limit-input">'+input('maxCompletionsPerDay','Earning limit',shopping?
        ' placeholder="1" aria-describedby="shopping-limit-default"':row.actionKey==='complete_recipe'?' placeholder="No daily limit"':' placeholder="No limit"')+'<span>/ day</span></span>'+
        (shopping?'<small id="shopping-limit-default" class="muted">Defaults to '+dailyLimitLabel(row.actionKey,null).toLowerCase()+'</small>':row.actionKey==='complete_recipe'?'<small class="muted">'+h(dailyLimitLabel(row.actionKey,null))+'</small>':''):
        h(dailyLimitLabel(row.actionKey,row.maxCompletionsPerDay)));
    const sync=tokiProgram()?'<td data-sync-key="'+h(row.actionKey)+'">'+
      (survey?actionSyncStatus(row)||'Per survey':external?'Managed by Toki':observed?
        '<span>Not linked to Hommio</span>'+button('Review activity','points-review-activity',{variant:'link',attrs:{'data-key':row.actionKey}}):
        row.configured===false&&livePoints?.storeActivities===null?'Check unavailable':syncCell(row))+'</td>':'';
    const reason=observed?'<small class="points-match">This Toki activity has the same name and frequency. Hommio has no verified link to it.</small>':'';
    return '<tr class="points-action-row"><td><strong>'+name+'</strong>'+info+reason+
      '</td><td>'+status+'</td><td>'+points+'</td><td>'+limit+'</td>'+sync+'</tr>';
  }

  function actionRow(row) {
    const {id,name} = row;
    const marker = hostedPoints?'':H.mockTag(H.resourceMockScope('points',row,['value','enabled']));
    const surveyManaged = hostedPoints&&isSurvey(row);
    const readOnly = hostedPoints&&!row.writable;
    const summary = h(surveyManaged ? surveyPointsHelp : actionSummary(row));
    const number = (field,idPrefix,label,placeholder='') => amount(idPrefix+id,row[field],label+' for '+name,
      'data-input="points-action" data-id="'+h(id)+'" data-field="'+field+'"'+placeholder);
    const enabled = surveyManaged ? 'Per survey' : readOnly ? (row.enabled?'Enabled':'Disabled') :
      '<input type="checkbox" id="res-enabled-'+h(id)+'" aria-label="Enable '+h(name)+'" data-input="points-action" data-id="'+h(id)+'" data-field="enabled" '+(row.enabled?'checked':'')+'>';
    const value = surveyManaged ? surveyPointsLink() : readOnly ? h(row.value??'—') : number('value','res-value-','Points');
    const fixedFrequency=hostedPoints?fixedActionFrequency(row.actionKey):null;
    return '<tr class="points-action-row"><td><strong>'+h(name)+'</strong>'+ (marker?' '+marker:'')+
      '<small id="points-meta-'+h(id)+'">'+summary+'</small>'+actionSyncStatus(row)+'</td>'+
      '<td data-caption="Enabled">'+enabled+'</td>'+
      '<td data-caption="Points per Action">'+value+'</td>'+
      '<td data-caption="'+(isSurvey(row)?'Frequency Limit':'Max Completions per Day')+'">'+(isSurvey(row)?'<span>Per eligible completion</span>':
        readOnly?'<span>'+h(row.maxCompletionsPerDay??'—')+'</span>':fixedFrequency?'<span>'+h(fixedFrequency)+'</span>':
        number('maxCompletionsPerDay','res-completions-','Max Completions per Day',' placeholder="No limit"'))+'</td></tr>';
  }

  function earningGroups() {
    return Object.entries(groups).map(([group,keys])=>{
      const actions=keys.flatMap(key=>draft.actions.filter(row=>row.actionKey===key));
      if(hostedPoints&&group==='General Actions')actions.push(...draft.actions.filter(row=>!actionKeys.has(row.actionKey)));
      return {group,actions};
    });
  }

  function earningRules() {
    if(draft.mode===loyalty && !hostedPoints) return '<p>'+H.providerText('Toki controls earning rates and frequency. Hommio rules are retained for Hommio Points.')+'</p>';
    const direct=directEarningRules();
    const columns=tokiProgram()?5:4;
    const rows = earningGroups().map(({group,actions},index)=>{
      if(hostedPoints&&group==='Conversion'&&!actions.length)return '';
      const id = 'points-group-'+index;
      return '<tbody class="points-group" data-points-group aria-labelledby="'+id+'"><tr class="points-group-title">'+
        '<th scope="rowgroup" colspan="'+columns+'"><h3 id="'+id+'">'+group+'</h3></th></tr>'+
        (actions.length ? actions.map(direct?directActionRow:actionRow).join('') :
          '<tr class="points-group-empty"><td colspan="'+columns+'">No supported actions in this dimension.</td></tr>')+'</tbody>';
    }).join('');
    const intro = hostedPoints
      ? (draft.actions.some(row=>row.writable)
        ? '<p>Set points per action and daily limits per card. Use Review changes to confirm and publish.</p>'
        : '<p class="muted">Current earning rules for eligible households.</p>')
      : '<p>Configure how many points households earn through different interactions with your brand.</p>'+
        '<p class="muted small">These rules apply to all eligible households.</p>';
    const description=draft.mode===loyalty?'Manage earning rules in Hommio. Saved changes sync to Toki automatically.':'Set how households earn points for eligible activity.';
    const needsEarning=!initial.actions.some(row=>row.enabled&&row.value>0);
    const guidance=direct&&!editingTab&&liveCanEdit&&!surveyRewardsOpen&&canEditEarning()?
      needsEarning?H.guide('Choose how customers earn points. Select Edit rules, turn on an action and enter its points value.'):
      savedTab!=='earning'?'':tokiProgram()?
        H.guide('Earning rules saved. Check the customer rewards page in Toki settings.',link('Toki settings','/brand/settings/integrations/toki'),'success'):
        H.guide('Earning rules saved. Check which coupons customers can unlock.',link('Review coupons',base+'rewards'),'success'):'';
    return guidance+(direct?ruleToolbar('earning',description,canEditEarning()):
      hostedPoints && draft.mode===loyalty ? '<p>'+H.providerText('Set what a signed-in member earns. Toki posts the points to their account.')+'</p>' : intro)+
      '<div class="table-scroll points-earning-table" role="region" tabindex="0" aria-label="Points earning rules"><table class="data-table res-earn" aria-label="Points Earning Rules">'+
      '<thead><tr>'+H.columnHeaders(direct?[
        ['Action','The shopper activity that can earn points.'],['Status','Whether the earning rule is active.'],
        ['Points','Points awarded for one eligible completion.'],['Earning limit','How often the activity can earn points.'],
        ...(tokiProgram()?[['Toki sync','Last sync result for this Hommio rule. Check Toki sync to compare its current settings.']]:[]),
      ]:[
        ['Action','The shopper activity that can earn points.'],
        ['Enabled','Whether this action currently earns points.'],
        ['Points per Action','The number of points awarded for one eligible completion.'],
        ['Max Completions per Day','The daily limit on the number of times this action can earn points.']
      ])+'</tr></thead>'+
      rows+'</table></div>'+(hostedPoints?surveyRewardsPanel():'');
  }

  const couponColumns = [
    {label:'Source', description:'The provider that supplied this coupon.', value:coupon=>coupon.source},
    {label:'Inventory', description:'The number of redemptions available or whether inventory is managed by the provider.',
      value:coupon=>coupon.inventory==null?'Provider managed':coupon.inventory+' available'},
    {label:'Valid through', description:'The recorded expiration date of the coupon.', value:coupon=>coupon.expires||'No end date'}
  ];
  const claimLimitColumn = {label:'Claims per household', description:'The maximum number of times a household can claim this coupon.',
    value:coupon=>coupon.claimLimit??coupon.claim_limit};

  function couponFacts(coupon) {
    if(!coupon) return '<p class="muted">Coupon unavailable</p>';
    const columns = claimLimitColumn.value(coupon)==null ? couponColumns : [...couponColumns,claimLimitColumn];
    return '<dl class="points-coupon-facts">'+columns.map(({label,value})=>
      '<div><dt>'+label+'</dt><dd>'+(label==='Source'?H.providerText(value(coupon)??'—'):h(value(coupon)??'—'))+'</dd></div>').join('')+'</dl>';
  }

  function couponRuleTable(coupons) {
    if(!draft.rules.length) return '<p class="muted">No coupon unlock rules yet.</p>';
    const byId = new Map(coupons.map(coupon=>[coupon.id,coupon]));
    const hasClaimLimit = !hostedPoints&&draft.rules.some(rule=>{
      const coupon=byId.get(rule.couponId);
      return coupon && claimLimitColumn.value(coupon)!=null;
    });
    const columns = hasClaimLimit ? [...couponColumns,claimLimitColumn] : couponColumns;
    const couponName = ['Coupon','The offer shoppers can unlock with points.'];
    const statusHeader = ['Status','Whether the redemption rule is active and whether its coupon is available.'];
    const pointsHeader = [hostedPoints?'Points required':'Required Points','The number of points required to unlock this offer.'];
    const headers = hostedPoints?[couponName,statusHeader,pointsHeader]:[
      couponName,pointsHeader,statusHeader,...columns.map(column=>[column.label,column.description]),
      ['Actions','The available controls for this coupon unlock rule.']
    ];
    const pending=new Set(hostedPoints?changedThresholds().map(change=>change.id):[]);
    const rows = draft.rules.map(rule=>{
      const coupon=byId.get(rule.couponId), name=coupon?.name??rule.couponId, state=availability(coupon);
      const status=badge(rule.enabled?'Active':'Inactive')+(state==='Available'?'':' '+badge(state));
      const edit=!hostedPoints||canEditThreshold(rule)?button('Edit','points-coupon-open',{
        size:hostedPoints?'sm':undefined,attrs:{'data-id':rule.couponId,'aria-label':'Edit '+name}}):'';
      const nameCell='<th scope="row">'+h(name)+'</th>';
      const statusCell='<td><div class="points-rule-status">'+status+'</div></td>';
      const threshold='<strong>'+h(rule.requiredPoints==null?'Set points':rule.requiredPoints+' pts')+'</strong>';
      if(hostedPoints)return '<tr data-coupon-rule>'+nameCell+statusCell+
        '<td><div class="points-threshold-control">'+threshold+edit+'</div>'+
        (pending.has(rule.couponId)?'<small class="points-pending">Pending publication</small>':'')+'</td></tr>';
      return '<tr data-coupon-rule>'+nameCell+'<td>'+threshold+'</td>'+statusCell+
        columns.map(({label,value})=>{
          const text=coupon?(value(coupon)??'—'):'—';
          return '<td>'+(label==='Source'?H.providerText(text):h(text))+'</td>';
        }).join('')+
        '<td>'+edit+'</td></tr>';
    }).join('');
    const label=hostedPoints?'Coupon Redemption Rules':'Coupon Unlock Rules';
    return '<div class="table-scroll" role="region" tabindex="0" aria-label="'+label+'"><table class="data-table points-coupon-table'+
      (hostedPoints?' points-redemption-table':'')+'" aria-label="'+label+'">'+
      '<thead><tr>'+H.columnHeaders(headers)+'</tr></thead><tbody>'+rows+'</tbody></table></div>';
  }

  function couponRules() {
    if(hostedPoints){
      if(livePoints.coupons)return directCouponRules();
      return couponReadError?'<p role="alert">'+H.loadError('coupon redemption rules')+'</p>'+button('Try again','points-retry-coupons'):
        '<p id="points-coupons-loading" role="status">Loading coupon redemption rules…</p>';
    }
    if(draft.mode===loyalty){
      return '<p>'+H.providerText('Toki manages new rewards.')+'</p>'+link('View membership',base+'membership');
    }
    const coupons=pointCoupons();
    return '<div class="points-rule-intro"><p>Set the number of points required for households to unlock each coupon.</p>'+
      (hostedPoints?'':button('Add Coupon Reward','points-coupon-open',{icon:'plus',attrs:{disabled:!coupons.length}}))+'</div>'+
      couponRuleTable(coupons)+
      (!coupons.length?'<p class="muted">No imported coupons. '+link('Open Coupons',base+'rewards')+'</p>':'');
  }

  const editRulesButton = (tab,canEdit) => !editingTab&&liveCanEdit&&canEdit?
    button('Edit rules','points-edit-rules',{variant:'secondary',icon:'pencil',attrs:{'data-tab':tab}}):'';
  function ruleToolbar(tab,description,canEdit,heading) {
    const title=heading?'<h2 class="points-redemption-heading">'+h(heading)+'</h2>':'<p>'+h(description)+'</p>';
    return '<div class="points-rule-intro">'+title+(heading&&editingTab===tab?'<span class="muted">Editing</span>':editRulesButton(tab,canEdit))+'</div>';
  }

  function directCouponRules() {
    const coupons=new Map(pointCoupons().map(coupon=>[coupon.id,coupon]));
    if(!draft.rules.length)return '<p class="muted">No active points-based coupons. Choose Points required in Coupons. '+
      link('Open Coupons',base+'rewards')+'</p>';
    const rows=draft.rules.map(rule=>{
      const coupon=coupons.get(rule.couponId);
      const display=coupon.shopifyDisplay;
      const codes=display?.codes?.join(', ');
      const reward=display?.type==='Free shipping'?display.type:display?.details?.[0]||display?.type||'—';
      const threshold=h(rule.requiredPoints)+' pts';
      const note=codes===coupon.name?'':codes;
      const icon='<span class="points-redemption-ticket">'+H.icon('ticket',18)+'</span>';
      return '<tr><th scope="row"><div class="points-redemption-coupon">'+icon+'<div><span>'+h(coupon.name)+'</span>'+
        (note?'<small>'+h(note)+'</small>':'')+'</div></div></th><td>'+h(reward)+'</td><td>'+threshold+'</td>'+
        '<td><div class="cp-claim-state" data-claim-status="'+h(coupon.id)+'">'+H.couponUI.issueStatus(coupon)+'</div></td>'+
        '<td>'+(liveCanEdit&&H.couponUI.pointThreshold(coupon)?.writable!==false?
          button('Edit rule','points-edit-coupon',{attrs:{'data-id':coupon.id}}):'—')+'</td></tr>';
    }).join('');
    const toolbar='<div class="points-rule-intro"><h2 class="points-redemption-heading">Coupon Redemption Rules</h2>'+link('Manage in Coupons',base+'rewards')+'</div>';
    return toolbar+'<div id="points-claim-guidance" tabindex="-1"></div>'+
      '<div class="table-scroll" role="region" tabindex="0" aria-label="Coupon Redemption Rules"><table class="data-table points-redemption-table points-redemption-details" aria-label="Coupon Redemption Rules">'+
        '<thead><tr><th scope="col">Coupon</th><th scope="col">Reward value</th><th scope="col">Required points</th><th scope="col">Status</th><th scope="col">Actions</th></tr></thead><tbody>'+rows+'</tbody></table></div>';
  }

  H.action('points-edit-coupon',el=>{
    const coupon=livePoints?.coupons?.find(row=>row.id===el.dataset.id);
    if(!liveCanEdit||tokiProgram()||!coupon)return;
    H.couponUI.openClaimRule(coupon,()=>{
      if(H.ctx.path!==route||!livePoints)return;
      livePoints={...livePoints,coupons:undefined};
      draft=null;couponReadError='';H.render();
    });
  });
  function ruleEditorFooter() {
    const timing=livePoints.balanceSource==='toki'?'Changes take effect after syncing with Toki.':'Changes take effect immediately after saving.';
    const surveyTiming=editorTab()==='earning'&&surveyRewardsOpen?' Surveys can award points while they are open.':'';
    return '<footer class="points-save-bar points-editor-bar">'+errors('res-points-error')+
      '<p class="points-editor-validation" id="points-editor-validation" role="status" hidden></p>'+
      '<div class="points-editor-actions"><p>'+timing+surveyTiming+'</p><div class="points-buttons">'+
      button('Cancel','points-cancel-editor',{variant:'ghost',attrs:{id:'points-discard'}})+
      button('Save changes','points-save-editor',{variant:'primary',attrs:{id:'points-save',disabled:true}})+'</div></div></footer>';
  }

  const pointsTabs=[
    {key:'earning',label:'Points Earning Rules',contentId:'points-earning',body:()=>providerDetails()+earningRules()},
    {key:'redemption',label:'Coupon Redemption Rules',contentId:'points-coupons',body:couponRules},
  ];

  function checkResult(){
    const check=livePoints?.check;
    if(!check||editingTab)return '';
    const review=check.issue?button('Review issues','points-review-issues',{variant:'link'}):'';
    const title=check.time?'Last checked '+window.WorkspaceTime.formatDisplay(check.time):'';
    return '<div data-toki-check-result>'+H.guide(check.message,review,check.tone,title)+'</div>';
  }
  H.action('points-review-issues',()=>{
    const key=livePoints?.check?.issue;
    const cell=Array.from(document.querySelectorAll('#points-earning [data-sync-key]')).find(node=>node.dataset.syncKey===key);
    if(cell){
      cell.tabIndex=-1;
      cell.focus();
      cell.scrollIntoView({block:'center',inline:'nearest'});
    }
  });

  function hostedRules(query) {
    if(tokiProgram())return '<section class="panel points-section" id="points-panel-earning" aria-labelledby="points-earning-heading">'+
      '<div class="panel-head"><h2 id="points-earning-heading">Points Earning Rules</h2>'+
      (tokiConnectionReady()&&!editingTab?button('Check Toki sync','points-check-sync',{variant:'secondary'}):'')+'</div>'+
      checkResult()+'<div class="panel-body" id="points-earning">'+providerDetails()+earningRules()+'</div></section>';
    const selected=selectedTab(query);
    const tabs=pointsTabs.map(({key,label})=>{
      const active=key===selected;
      return '<button type="button" class="tab" role="tab" id="points-tab-'+key+'" aria-controls="points-panel-'+key+'" '+
        'aria-selected="'+active+'" tabindex="'+(active?0:-1)+'" data-do="points-tab" data-tab="'+key+'">'+label+'</button>';
    }).join('');
    const panels=pointsTabs.map(({key,contentId,body})=>{
      const active=key===selected;
      const directRedemption=key==='redemption';
      return '<section class="panel points-section points-rule-panel'+(directRedemption?' points-redemption-panel':'')+'" role="tabpanel" id="points-panel-'+key+'" aria-labelledby="points-tab-'+key+'"'+
        (active?'':' hidden')+'><div class="panel-body" id="'+contentId+'">'+(active?body():'')+'</div>'+
        (active&&directRedemption&&editingTab===key?ruleEditorFooter():'')+'</section>';
    }).join('');
    return '<div class="tabs points-tabs" id="points-tabs" role="tablist" aria-label="Points rules">'+tabs+'</div>'+panels;
  }

  H.page(route,(_path,query)=>{
    if(savedTab!==selectedTab(query)||editingTab)savedTab=undefined;
    const target=query.get('survey');
    if(target && requestedSurvey!==target){
      requestedSurvey=target;
      surveyRewardsOpen=true;
      focusSurvey=true;
    }
    if(hostedPoints&&livePoints?.available===false)return H.head({title:'Points'})+
      '<p>Points earning rules are available in the DTC channel.</p>';
    if(hostedPoints&&(!livePoints||(selectedTab(query)==='earning'&&!livePoints.actions)))return H.head({title:'Points'})+
      (pointReadError?'<p role="alert">'+h(pointReadError)+'</p>'+button('Try again','points-retry'):'<p id="points-live-loading" role="status">Loading Points…</p>');
    loadDraft();
    const direct=directEditor(selectedTab(query));
    const rules=hostedPoints?hostedRules(query):section('Points Program',pointProgram()+'<div id="points-provider">'+providerDetails()+'</div>')+
      section('Points Earning Rules',earningRules(),'points-earning')+section('Coupon Unlock Rules',couponRules(),'points-coupons');
    return H.head({title:'Points',desc:tokiProgram()?'Manage how members earn points.':'Manage how households earn points and unlock coupon rewards.',
      actions:'<div class="points-status" id="points-status" role="status" tabindex="-1"></div>'})+
      '<div class="points-page stack'+(direct?' points-direct':'')+'">'+rules+
      (direct?(editorTab()==='earning'?ruleEditorFooter():''):
      '<footer id="points-save-bar" class="points-save-bar"'+(hostedPoints?' hidden':'')+'>'+errors('res-points-error')+'<div class="points-buttons">'+
      button('Discard','points-discard',{attrs:{id:'points-discard'}})+
      button(hostedPoints?'Review changes':'Save Changes','points-review',{variant:'primary',attrs:{id:'points-save'}})+'</div></footer>')+'</div>';
  });

  H.action('points-tab',tab=>{
    if(tab.getAttribute('aria-selected')==='true')return;
    const query=new URLSearchParams(H.ctx.query);
    if(tab.dataset.tab==='redemption')query.set('tab','redemption');
    else query.delete('tab');
    H.go(route+(query.size?'?'+query:''));
    if(!leaveEditor)byId(tab.id)?.focus({preventScroll:true});
  });
  H.action('points-retry',()=>{pointReadError='';H.render();});
  H.action('points-retry-coupons',()=>{couponReadError='';H.render();});
  H.action('points-retry-survey-rewards',()=>{surveyRewardsError='';surveyRewardsRead=undefined;H.render();});
  H.action('points-survey-rewards',()=>{
    if(savingRules)return;
    if(surveyRewardsOpen&&changedSurveyRewards().length){
      H.toast('Save or cancel your survey reward changes before closing.');
      return;
    }
    surveyRewardsOpen=!surveyRewardsOpen;
    H.render();
    byId(surveyRewardsOpen?'points-survey-heading':'points-survey-toggle')?.focus();
  });
  async function readPoints(scope){
    const url='/api/admin/points?view=live&channel='+encodeURIComponent(H.channel())+
      (scope?'&scope='+scope:'')+(scope==='earning'?'&visible=1':'');
    const early=window.takeInitialBrandRead?.(url);
    const response=(early&&await early)||await fetch(url,{credentials:'same-origin',cache:'no-store'});
    if(response.status===401)throw new Error('Sign in to view Points.');
    if(!response.ok){
      const detail=scope==='survey-rewards'?await response.json().catch(()=>null):null;
      throw new Error(detail?.error||H.loadError(scope==='survey-rewards'?'survey rewards':'points rules'));
    }
    return response.json();
  }
  function summarizeCheck(rows,points){
    const issues=rows.filter(row=>row.tokiSync&&row.tokiSync!=='ready');
    const unlinked=rows.filter(storeActivity);
    const synced=rows.filter(row=>row.tokiSync==='ready').length;
    const drift=issues.filter(row=>row.tokiSync==='drift').length;
    const counts=[synced+' synced',unlinked.length&&unlinked.length+' not linked',drift&&drift+' out of sync',
      issues.length>drift&&(issues.length-drift)+' need attention'].filter(Boolean);
    const partial=points.storeActivities===null;
    const issue=(issues[0]||unlinked[0])?.actionKey;
    const message=partial?'Could not check store activities. Try again.':issue?counts.join(' · '):
      synced?'All linked rules are in sync.':'No linked rules to check.';
    return {message,issue,tone:partial?'error':issue?'warning':'success',time:new Date()};
  }
  async function checkSync(el,key){
    const points=livePoints;
    if(!points||editingTab||points.checking)return;
    points.checking=true;
    const label=el.textContent;
    el.disabled=true;
    el.textContent=key?'Retrying…':'Checking…';
    const current=()=>points===livePoints&&!editingTab&&H.ctx.path===route;
    try{
      if(key){
        const response=await fetch('/api/admin/points?view=live&channel=dtc',{method:'POST',credentials:'same-origin',
          headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'retry-toki',key})});
        if(!response.ok)throw Error();
      }
      const result=await readPoints('toki-sync');
      if(!current())return;
      if(result.reconnect){
        points.needsReconnect=true;
        points.storeActivities=undefined;
        points.lookup=(points.lookup||0)+1;
        points.check={message:'Reconnect Toki to check your rules.',tone:'warning'};
      }else{
        if(!result.rules)throw Error();
        const rows=draft.actions.filter(row=>!isSurvey(row)&&!/managed (?:in|by) toki/i.test(row.unavailableReason||''));
        for(const row of rows){
          const action=row.actionKey;
          const value=result.rules[action]??(row.enabled?'drift':null);
          row.tokiSync=value;
          initial.actions.find(item=>item.id===action).tokiSync=value;
          points.actions.find(item=>item.key===action).tokiSync=value;
        }
        await compareStoreRules(points);
        if(!current())return;
        points.check=summarizeCheck(rows,points);
      }
    }catch{
      points.check={message:'Could not check Toki sync. Try again.',tone:'error'};
    }finally{
      points.checking=false;
      el.disabled=false;
      el.textContent=label;
    }
    if(!current())return;
    H.render();
    H.toast(points.check.message);
  }
  H.action('points-check-sync',el=>checkSync(el));
  H.action('points-sync-retry',el=>checkSync(el,el.dataset.key));
  const readSurveyRewards = () => surveyRewardsRead ??= readPoints('survey-rewards');
  H.afterRender(({path})=>{
    if(surveySyncTimer)clearTimeout(surveySyncTimer);
    if(path!==route){
      savedTab=undefined;
      if(hostedPoints){
        livePoints=undefined;liveCanEdit=false;pointReadError='';couponReadError='';draft=null;editingTab=undefined;leaveEditor=undefined;
        surveyRewards=undefined;surveyRewardsRead=undefined;surveyRewardsOpen=false;surveyRewardsError='';requestedSurvey=undefined;focusSurvey=false;
      }
      return;
    }
    if(byId('points-claim-guidance'))H.couponUI.watchClaims(livePoints,true);
    if(byId('points-status'))updateStatus();
    byId('points-tabs')?.addEventListener('keydown',event=>{
      const tab=event.target;
      if(tab.getAttribute('role')!=='tab')return;
      const destinations={Home:'earning',End:'redemption',
        ArrowRight:tab.dataset.tab==='earning'?'redemption':'earning',ArrowLeft:tab.dataset.tab==='earning'?'redemption':'earning'};
      if(!Object.hasOwn(destinations,event.key))return;
      event.preventDefault();
      byId('points-tab-'+destinations[event.key]).click();
    });
    const loadingCoupons=byId('points-coupons-loading');
    if(loadingCoupons)void readPoints('redemption').then(body=>{
      if(!loadingCoupons.isConnected)return;
      const tabFocused=document.activeElement===byId('points-tab-redemption');
      livePoints=body.tokiConnected===livePoints.tokiConnected?{...livePoints,coupons:body.coupons}:undefined;
      draft=null;
      H.render();
      if(tabFocused)byId('points-tab-redemption')?.focus({preventScroll:true});
    }).catch(()=>{if(loadingCoupons.isConnected){couponReadError='unavailable';H.render();}});
    const loadingSurveys=byId('points-survey-loading');
    if(loadingSurveys)void readSurveyRewards().then(body=>{
      if(!loadingSurveys.isConnected)return;
      if(!Array.isArray(body.surveyRewards))throw new Error(H.loadError('survey rewards'));
      surveyRewards=body.surveyRewards;
      initial.surveyRewards=surveyRewardDrafts();
      draft.surveyRewards=structuredClone(initial.surveyRewards);
      const headingFocused=document.activeElement===byId('points-survey-heading');
      H.render();
      if(headingFocused&&!requestedSurvey)byId('points-survey-heading')?.focus({preventScroll:true});
    }).catch(err=>{
      if(loadingSurveys.isConnected){surveyRewardsError=err.message;H.render();}
    });
    if(focusSurvey&&surveyRewardsOpen&&(surveyRewards||surveyRewardsError)){
      focusSurvey=false;
      (byId('points-survey-'+requestedSurvey)||byId('points-survey-heading'))?.focus();
    }
    const rewardsPanel=byId('points-survey-rewards');
    if(rewardsPanel&&!rewardsPanel.hidden&&tokiBound()&&!editingTab&&!dirty()&&
      surveyRewards?.some(row=>['pending','syncing','verify','retry'].includes(row.tokiSync))){
      surveySyncTimer=setTimeout(()=>{
        void readPoints('survey-rewards').then(({surveyRewards:rows})=>{
          if(!rewardsPanel.isConnected||editingTab||dirty()||savingRules||
            rewardsPanel.contains(document.activeElement)||!Array.isArray(rows))return;
          surveyRewards=rows;
          draft=null;
          H.render();
        }).catch(()=>{});
      },10000);
    }
    const pending=byId('points-live-loading');
    if(!pending)return;
    if(surveyRewardsOpen)void readSurveyRewards().catch(()=>{});
    void (async()=>{
      const accountRead=H.readWorkspaceAccount?.().catch(()=>null);
      const tab=selectedTab(H.ctx.query);
      const rules=readPoints(tab);
      const store=tab==='earning' && H.channel()==='dtc' && H.tokiBound?.()!==false
        ? readPoints('toki-activities').catch(()=>null) : null;
      const body=await rules;
      const account=await accountRead;
      if(!pending.isConnected)return;
      if(!body||typeof body!=='object'||(body.available!==false&&tab==='earning'&&!Array.isArray(body.actions)))throw Error(H.loadError('points rules'));
      livePoints=body;
      if(tab==='earning')void compareStoreRules(body,store);
      if(body.available!==false)H.setTokiBinding(body.tokiConnected);
      liveCanEdit=account?.access?.canWriteConfig===true;
      draft=null;
      H.render();
    })().catch(err=>{if(pending.isConnected){pointReadError=err.message.startsWith('Sign in')?err.message:H.loadError('points rules');H.render();}});
  });
  H.action('points-program',el=>{
    draft.mode = el.value;
    byId('points-provider').innerHTML = providerDetails();
    byId('points-earning').innerHTML = earningRules();
    byId('points-coupons').innerHTML = couponRules();
    updateStatus();
  });
  H.action('points-action',el=>{
    const row = findAction(el.dataset.id);
    if(!row || (hostedPoints&&!row.writable))return;
    const direct=directEarningRules();
    if(direct&&(editingTab!=='earning'||savingRules))return;
    row[el.dataset.field] = el.type==='checkbox' ? el.checked : el.validity.badInput ? 'Invalid' : numeric(el.value);
    if(direct)byId('res-points-error').hidden=true;
    updateStatus();
  });
  H.action('points-discard',()=>{
    draft = null;
    H.render();
    byId('points-status').focus({preventScroll:true});
  });

  const wholePoints=value=>whole(value)&&Number(value)<=2147483647;
  const findSurveyReward = id => draft.surveyRewards.find(row=>row.id===id);
  function validRuleInput(el) {
    if(el.dataset.input==='points-survey-reward'){
      const row=findSurveyReward(el.dataset.id);
      if(el.dataset.field==='points')return row.points===null||wholePoints(row.points)&&row.points>0;
      if(row.points===null)return row.maxPoints===null;
      return row.maxPoints==null||wholePoints(row.maxPoints)&&
        (draft.mode!==loyalty||!(row.points>0)||row.maxPoints%row.points===0);
    }
    if(el.dataset.input==='points-direct-threshold'){
      const saved=initial.rules.find(rule=>rule.couponId===el.dataset.id);
      return !el.validity.badInput&&(el.value===''?saved.requiredPoints==null:wholePoints(el.value));
    }
    if(el.type==='checkbox')return true;
    const row=findAction(el.dataset.id);
    if(el.dataset.field==='value')return row.value==null?!row.enabled:wholePoints(row.value);
    return row.maxCompletionsPerDay==null||wholePoints(row.maxCompletionsPerDay)&&row.maxCompletionsPerDay>0;
  }

  function updateRuleEditor() {
    const tab=editorTab();
    if(!tab)return;
    const changed=tab==='earning'?new Set([...changedActions().map(action=>action.key),...changedSurveyRewards().map(row=>row.id)]):
      new Set(changedThresholds().map(rule=>rule.id));
    let valid=true;
    byId('points-panel-'+tab).querySelectorAll('[data-input]').forEach(el=>{
      const row=el.dataset.input==='points-action'?findAction(el.dataset.id):null;
      const survey=el.dataset.input==='points-survey-reward'?findSurveyReward(el.dataset.id):null;
      el.disabled=savingRules||Boolean(row&&!row.enabled&&el.type!=='checkbox')||
        Boolean(survey&&!(survey.points>0)&&el.dataset.field==='maxPoints');
      const fieldValid=!changed.has(el.dataset.id)||validRuleInput(el);
      const errorId=el.id+'-error';
      let error=byId(errorId);
      if(fieldValid||el.disabled){
        el.removeAttribute('aria-invalid');
        if(error){error.remove();el.removeAttribute('aria-errormessage');}
      }else{
        el.setAttribute('aria-invalid','true');
        el.setAttribute('aria-errormessage',errorId);
        if(!error){
          error=document.createElement('div');
          error.id=errorId;error.className='points-field-error';error.setAttribute('role','alert');
          (el.closest('td')||el.parentElement).append(error);
        }
        const field=el.dataset.field;
        error.textContent=survey?field==='points'?'Enter a positive whole number or leave this field blank.':
          draft.mode===loyalty&&survey.points>0&&survey.maxPoints%survey.points!==0?
          'Enter a multiple of the points per submission.':'Enter a valid maximum points value.':
          field==='maxCompletionsPerDay'?'Enter a positive whole number for the earning limit.':'Enter a valid whole number of points.';
      }
      valid=valid&&fieldValid;
    });
    byId('points-discard').disabled=savingRules;
    const save=byId('points-save');
    save.disabled=savingRules||!dirty()||!valid;
    save.textContent=savingRules?'Saving…':'Save changes';
    save.toggleAttribute('data-busy-label',savingRules);
    if(savingRules)save.setAttribute('aria-busy','true');
    else save.removeAttribute('aria-busy');
    const notice=byId('points-editor-validation');
    notice.hidden=valid;
    if(!valid)notice.textContent='Check the highlighted fields before saving.';
  }

  function renderRuleEditor(focus) {
    const top=window.scrollY;
    H.render();
    window.scrollTo(0,top);
    document.querySelector(focus)?.focus({preventScroll:true});
  }

  H.action('points-edit-rules',el=>{
    if(!directEditor(el.dataset.tab)||!liveCanEdit||editingTab)return;
    editingTab=el.dataset.tab;
    renderRuleEditor('#points-panel-'+editingTab+' input:not(:disabled)');
  });
  H.action('points-survey-reward',el=>{
    if(!surveyEditorOpen()||savingRules)return;
    const row=findSurveyReward(el.dataset.id);
    if(!row?.editable)return;
    const field=el.dataset.field;
    row[field]=el.validity.badInput?'Invalid':numeric(el.value);
    if(field==='points'&&row.points===null){
      row.maxPoints=null;
      el.closest('tr').querySelector('[data-field="maxPoints"]').value='';
    }
    byId('res-points-error').hidden=true;
    updateRuleEditor();
  });
  H.action('points-direct-threshold',el=>{
    if(editingTab!=='redemption'||savingRules)return;
    const rule=draft.rules.find(rule=>rule.couponId===el.dataset.id);
    if(!canEditThreshold(rule))return;
    rule.requiredPoints=el.validity.badInput?'Invalid':numeric(el.value);
    byId('res-points-error').hidden=true;
    updateRuleEditor();
  });
  H.action('points-cancel-editor',()=>{
    if(savingRules)return;
    editingTab=undefined;
    draft=null;
    renderRuleEditor(surveyRewardsOpen?'#points-survey-heading':'[data-do="points-edit-rules"]');
  });

  H.beforeNavigate?.(proceed=>{
    if(H.ctx.path!==route||!editorTab())return false;
    if(savingRules)return true;
    if(!dirty()){
      editingTab=undefined;
      return false;
    }
    leaveEditor=proceed;
    H.dialog('Unsaved changes','<p>You have unsaved changes. Leave without saving?</p>',
      button('Keep editing','shell-close',{variant:'ghost'})+button('Discard changes','points-leave-editor',{variant:'primary'}));
    return true;
  });
  byId('overlay')?.addEventListener('close',event=>{
    if(!event.currentTarget.open)leaveEditor=undefined;
  });
  H.action('points-leave-editor',()=>{
    const proceed=leaveEditor;
    leaveEditor=undefined;
    editingTab=undefined;
    draft=null;
    H.close();
    proceed?.();
  });
  window.addEventListener?.('beforeunload',event=>{
    if(editorTab()&&dirty()){
      event.preventDefault();
      event.returnValue='';
    }
  });

  H.action('points-save-editor',async control=>{
    const tab=editorTab();
    if(!liveCanEdit||!tab||savingRules||control.disabled)return;
    const earning=tab==='earning';
    const toki=earning&&livePoints.balanceSource==='toki';
    const actions=earning?changedActions():[];
    const rewards=earning?changedSurveyRewards():[];
    const thresholds=earning?[]:changedThresholds();
    const payload=earning?{action:toki?'publish-toki':'publish',actions,thresholds}:{action:'publish-thresholds',thresholds};
    if(rewards.length)payload.surveyRewards=rewards;
    savingRules=true;
    byId('res-points-error').hidden=true;
    updateRuleEditor();
    try{
      const response=await fetch('/api/admin/points?view=live&channel=dtc',{method:'POST',credentials:'same-origin',
        headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
      const result=await response.json().catch(()=>null);
      if(!response.ok||!result)throw new Error(result?.error||'Could not save the rules. Try again.');
      if(H.ctx.path!==route)return;
      if(rewards.length)surveyRewards=result.surveyRewards;
      const updatedActions=new Map(actions.map(action=>[action.key,action]));
      const updatedThresholds=new Map(thresholds.map(change=>[change.id,change.points]));
      livePoints={...livePoints,
        actions:livePoints.actions?.map(row=>{
          const change=updatedActions.get(row.key);
          return change?{...row,points:change.points,enabled:change.enabled,maxCompletionsPerDay:change.maxCompletionsPerDay,
            ...(toki?{configured:true,tokiSync:result.tokiSync??'pending'}:{})}:row;
        }),
        coupons:livePoints.coupons?.map(coupon=>updatedThresholds.has(coupon.id)?{...coupon,enabled:true,unlocks:[
          ...coupon.unlocks.filter(rule=>rule.conditionKey!=='points'||rule.audience!=='everyone'),
          {conditionKey:'points',audience:'everyone',points:updatedThresholds.get(coupon.id),writable:true},
        ]}:coupon),
      };
      savedTab=tab;
      editingTab=undefined;
      draft=null;
      if(thresholds.length)H.invalidateCouponCatalog?.();
      renderRuleEditor(surveyRewardsOpen?'#points-survey-heading':'[data-do="points-edit-rules"]');
      if(rewards.length&&!actions.length)H.toast('Survey rewards saved.');
      else H.toast(earning?'Points earning rules updated.':'Coupon redemption rules updated.',
        toki?'Changes take effect after syncing with Toki.':earning?'New rules are now active.':'');
    }catch(err){if(byId('res-points-error'))error('res-points-error',err.message);}
    finally{savingRules=false;updateRuleEditor();}
  });

  // Names in older records can adopt a synced ID when exactly one tier matches.
  function matchedLevel(rule, synced) {
    if(rule.tierId) return synced.find(level=>level.id===rule.tierId);
    const matches = synced.filter(level=>[level.level,level.display,level.id].includes(rule.tier));
    return matches.length===1 ? matches[0] : undefined;
  }

  function couponSelector(coupons) {
    return '<fieldset class="points-coupon-selector res-picker"><legend>Choose from Coupons</legend>'+
      amount('points-coupon-search','','Search imported coupons','placeholder="Search imported coupons" data-input="res-filter" autofocus','search')+
      '<div class="points-coupon-choices">'+coupons.map(({coupon,state,duplicate})=>{
        return '<label class="points-coupon-choice" data-filter-value="'+h([coupon.name,coupon.source,coupon.code].join(' ').toLowerCase())+'">'+
          '<input type="radio" name="points-coupon" value="'+h(coupon.id)+'" aria-label="'+h(coupon.name)+'" '+(duplicate||state!=='Available'?'disabled':'')+'>'+
          '<span><strong>'+h(coupon.name)+'</strong><small>'+H.providerText(coupon.source)+'</small></span>'+
          badge(duplicate?'Already linked':state)+'</label>';
      }).join('')+'</div><p class="muted" data-empty-filter hidden>No matching imported coupons.</p></fieldset>';
  }

  H.action('points-coupon-open',el=>{
    const rule = draft.rules.find(item=>item.couponId===el.dataset.id);
    if(hostedPoints&&!canEditThreshold(rule))return;
    const coupon = rule && findCoupon(rule.couponId);
    const choices = rule ? [] : H.pointsCoupons().map(coupon=>({
      coupon,state:availability(coupon),duplicate:draft.rules.some(item=>item.couponId===coupon.id)
    }));
    const canAdd = choices.some(({state,duplicate})=>state==='Available'&&!duplicate);
    const empty = canAdd ? '' : '<p class="muted">No unlinked coupons are available. '+link('Open Coupons',base+'rewards')+'</p>';
    const details = rule
      ? '<h3>'+h(coupon?.name??rule.couponId)+'</h3>'+badge(availability(coupon))+couponFacts(coupon)
      : couponSelector(choices)+empty;
    const inputAttrs=hostedPoints?'autofocus data-input="points-threshold-input" data-saved-value="'+h(rule.requiredPoints)+'"':rule?'autofocus':'';
    const editStatus=hostedPoints?'<p class="muted small">Apply stages this threshold for review. It takes effect after publishing.</p>':
      '<label class="points-check"><input type="checkbox" id="points-coupon-active" '+(rule?.enabled!==false?'checked':'')+'> Active</label>';
    openDrawer(rule?'Edit Coupon Reward':'Add Coupon Reward','<div class="res-form">'+details+
      field('Required Points',amount('points-required',rule?.requiredPoints,'Required Points',inputAttrs))+
      '<p class="muted small">'+unlockCopy+'</p>'+editStatus+errors('points-drawer-error')+'</div>',
      closeButton()+button(rule?'Apply':'Add Reward','points-coupon-apply',{variant:'primary',
        attrs:{'data-id':rule?.couponId,disabled:hostedPoints||!rule&&!canAdd}}));
    if(!rule) byId('points-coupon-search').addEventListener('keydown',event=>{
      if(event.key!=='Escape') return;
      // Chromium clears a populated search field before it dismisses the dialog.
      event.preventDefault();
      H.close();
    });
  });

  H.action('points-threshold-input',el=>{
    const apply=byId('overlay').querySelector('[data-do="points-coupon-apply"]');
    apply.disabled=numeric(el.value.trim())===numeric(el.dataset.savedValue) && !el.validity.badInput;
    byId('points-drawer-error').hidden=true;
  });

  H.action('points-coupon-apply',el=>{
    const existing = el.dataset.id;
    const id = existing || document.querySelector('input[name="points-coupon"]:checked')?.value;
    const required = inputValue('points-required');
    const fail = message=>error('points-drawer-error',message);
    if(!id) return fail('Select an available imported coupon.');
    if(!whole(required)) return fail('Enter a non-negative whole number for required points.');
    const previous = draft.rules.find(rule=>rule.couponId===id);
    if(hostedPoints&&!canEditThreshold(previous))return fail('This coupon threshold is read-only.');
    const enabled = hostedPoints ? previous.enabled : byId('points-coupon-active').checked;
    if(!existing && previous) return fail('This coupon already has an unlock rule.');
    const state = availability(findCoupon(id));
    if((!previous || enabled && !previous.enabled) && state!=='Available') return fail('This coupon is unavailable: '+state+'.');
    const next = {...previous,couponId:id,requiredPoints:Number(required),enabled};
    draft.rules = previous ? draft.rules.map(rule=>rule.couponId===id?next:rule) : [...draft.rules,next];
    H.close();
    byId('points-coupons').innerHTML = couponRules();
    byId('points-coupons').querySelector('[data-do="points-coupon-open"][data-id="'+CSS.escape(id)+'"]')?.focus({preventScroll:true});
    updateStatus();
  });

  function validationError() {
    if(!same(snapshot,readSettings())) return 'Points settings changed in another tab. Reload to edit the latest settings.';
    if(hostedPoints){
      const actions=changedActions();
      for(const action of actions){
        if((action.enabled||action.points!==null) && (!whole(action.points)||action.points>2147483647))
          return 'Enter non-negative whole-number points for each edited action.';
        if(action.maxCompletionsPerDay!==null && (!whole(action.maxCompletionsPerDay)||action.maxCompletionsPerDay<1||action.maxCompletionsPerDay>2147483647))
          return 'Enter a positive whole-number daily limit or leave it blank.';
      }
      return actions.length||changedThresholds().length?'':'Edit an earning rule or coupon threshold before publishing.';
    }
    if(draft.mode===loyalty && !canUseTiers()) return H.connected('toki')
      ? 'Connect Shopify for household matching before saving Integrated Loyalty.'
      : 'Connect Toki before saving Integrated Loyalty.';
    for(const row of draft.actions.filter(action=>actionKeys.has(action.actionKey))) {
      if(!whole(row.value)) return row.name+' needs non-negative whole-number points.';
      if(row.maxCompletionsPerDay!=null && (!whole(row.maxCompletionsPerDay) || Number(row.maxCompletionsPerDay)<1))
        return row.name+' needs a positive whole number for Max Completions per Day.';
      if(isSurvey(row)) continue;
      const {cap,tiers=[]} = draft.caps[row.id] ?? {};
      if(row.enabled && row.limit!=null && row.limit<row.value) return row.name+' has a saved daily points cap of '+row.limit+'. Enter '+row.limit+' points per action or fewer.';
      if(row.enabled && cap!=null && cap<row.value) return row.name+' has a saved per-card limit of '+cap+'. Enter '+cap+' points per action or fewer.';
      const synced = canUseTiers() ? levels() : [];
      if(row.enabled && !initial.actions.find(old=>old.id===row.id)?.enabled && row.limit!=null && tiers.some(rule=>matchedLevel(rule,synced) && rule.points>row.limit))
        return row.name+' cannot be enabled because a saved tier rate exceeds its daily points cap.';
    }
    const coupons = H.pointsCoupons();
    for(const rule of draft.rules.filter(rule=>rule.enabled)) {
      const original = initial.rules.find(old=>old.couponId===rule.couponId);
      if(!original?.enabled && availability(findCoupon(rule.couponId,coupons))!=='Available')
        return 'A selected coupon is unavailable. Review the coupon unlock rules.';
    }
    return '';
  }

  function pointsReviewList() {
    const changes=new Map(changedActions().map(change=>[change.key,change]));
    const thresholds=changedThresholds();
    const coupons=pointCoupons();
    const status=enabled=>enabled?'Enabled':'Disabled';
    const points=value=>value==null?'Not set':value+' pts';
    const transition=(before,after)=>before===after?after:before+' → '+after;
    const item=(title,fields,note='')=>'<li><strong>'+h(title)+'</strong><dl class="points-review-values">'+
      fields.map(([label,value])=>'<dt>'+h(label)+'</dt><dd>'+h(value)+'</dd>').join('')+'</dl>'+note+'</li>';
    const actions=earningGroups().flatMap(group=>group.actions).filter(row=>changes.has(row.actionKey)).map(row=>{
      const {key,expected,enabled,points:nextPoints,maxCompletionsPerDay}=changes.get(row.actionKey);
      const fixedFrequency=fixedActionFrequency(key);
      const frequency=value=>key==='add_shopping_item'||key==='complete_recipe'?dailyLimitLabel(key,value):value??'No limit';
      return item(row.name,[
        ['Status',transition(status(expected.enabled),status(enabled))],
        ['Points per action',transition(points(expected.points),points(nextPoints))],
        [(fixedFrequency&&key!=='open_card')||key==='complete_recipe'?'Frequency limit':'Max completions per day',fixedFrequency||
          transition(frequency(expected.maxCompletionsPerDay),frequency(maxCompletionsPerDay))],
      ],key==='add_shopping_item'?'<p class="muted small">The shopping list rule applies to items added after publishing.</p>':'');
    });
    const couponsSummary=thresholds.map(({id,expected,points:nextPoints})=>item(findCoupon(id,coupons)?.name??id,[
      ['Points required',transition(expected==null?'No threshold':points(expected),points(nextPoints))],
    ]));
    return '<ol class="points-review-list" aria-label="Pending Points changes">'+actions.join('')+couponsSummary.join('')+'</ol>'+
      (thresholds.length?'<p>'+unlockCopy+'</p>':'');
  }

  H.action('points-review',()=>{
    const problem = validationError();
    if(problem) return error('res-points-error',problem);
    const details = hostedPoints ? pointsReviewList()
      : '<p>'+H.providerText(draft.mode===loyalty?'Toki will provide balances and rewards.':unlockCopy)+'</p>';
    H.dialog('Review Points changes','<div class="res-form"><p><strong>'+settingLabel(draft.mode)+'</strong></p>'+
      '<p>All eligible households in this brand’s DTC channel.</p>'+
      (hostedPoints?'<p>Changes apply when published.</p>':'<p>Effective immediately in this preview workspace.</p>')+
      details+errors('points-publish-error')+'</div>',
      closeButton()+button('Publish changes','points-publish',{variant:'primary'}));
  });

  function changedThresholds(){
    const saved=new Map(initial.rules.map(rule=>[rule.couponId,rule]));
    return draft.rules.flatMap(rule=>{
      const before=saved.get(rule.couponId);
      return before?.enabled&&before.writable&&before.requiredPoints!==rule.requiredPoints?
        [{id:rule.couponId,expected:before.requiredPoints,points:rule.requiredPoints}]:[];
    });
  }

  function changedActions(){
    const rule = row => ({enabled:row.enabled,points:row.value,maxCompletionsPerDay:row.maxCompletionsPerDay});
    return draft.actions.filter(row=>row.writable).flatMap(row=>{
      const expected=rule(initial.actions.find(saved=>saved.id===row.id));
      const next=rule(row);
      return same(expected,next)?[]:[{key:row.actionKey,expected,...next}];
    });
  }

  function changedSurveyRewards(){
    const original=new Map(initial.surveyRewards.map(row=>[row.id,row]));
    return draft.surveyRewards.filter(row=>row.editable&&!same(row,original.get(row.id))).map(row=>({
      id:row.id,revision:row.revision,points:row.points,maxPoints:row.maxPoints,
    }));
  }

  H.action('points-publish',async el=>{
    const problem = validationError();
    if(problem) return error('points-publish-error',problem);
    if(hostedPoints){
      const actions=changedActions(), thresholds=changedThresholds();
      const payload=livePoints.balanceSource==='toki' ? {action:'publish-toki',actions,thresholds} :
        actions.length ? {action:'publish',actions,thresholds} : {action:'publish-thresholds',thresholds};
      const confirmation=el.closest('dialog');
      const dismissButtons=confirmation.querySelectorAll('[data-do="shell-close"]');
      const blockDismiss=event=>{
        if(event.type!=='cancel'&&event.target!==confirmation)return;
        event.preventDefault();
        event.stopImmediatePropagation();
      };
      confirmation.addEventListener('cancel',blockDismiss);
      confirmation.addEventListener('click',blockDismiss,true);
      dismissButtons.forEach(control=>{control.disabled=true;});
      el.disabled=true;
      el.textContent='Publishing…';
      el.setAttribute('aria-busy','true');
      el.setAttribute('data-busy-label','');
      byId('points-publish-error').hidden=true;
      try {
        const response=await fetch('/api/admin/points?view=live&channel=dtc',{method:'POST',credentials:'same-origin',
          headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
        const result=await response.json();
        if(!response.ok)throw new Error(result.error||'Could not publish Points settings.');
        if(H.ctx.path===route){
          livePoints=undefined;draft=null;
          H.close();H.render();H.toast(result.tokiSync==='pending'?'Saved. Syncing earning rules with Toki.':'Points settings saved');
        }
      }catch(err){if(el.isConnected)error('points-publish-error',err.message);}
      finally{
        confirmation.removeEventListener('cancel',blockDismiss);
        confirmation.removeEventListener('click',blockDismiss,true);
        dismissButtons.forEach(control=>{control.disabled=false;});
        if(el.isConnected){
          el.disabled=false;el.textContent='Publish changes';
          el.removeAttribute('aria-busy');el.removeAttribute('data-busy-label');
        }
      }
      return;
    }
    const originals = new Map(initial.actions.map(row=>[row.id,row]));
    const settings = {...snapshot,
      'resource-points':draft.actions.map(row=>H.pointsActionWithOrigins(originals.get(row.id),row)),
      'action-caps':draft.caps,
      'points-mode':draft.mode,
      'coupon-unlocks':draft.rules,
      'survey-earning':draft.survey
    };
    try {
      H.set('points-settings',settings,{requirePersistence:true});
    } catch {
      return error('points-publish-error','Points could not be saved to this browser. Your edits are still here. Try publishing again.');
    }
    draft = null;
    H.close();
    H.render();
    byId('points-status').focus({preventScroll:true});
    H.toast('Points settings saved');
  });
})();
