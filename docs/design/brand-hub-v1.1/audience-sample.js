(() => {
  'use strict';
  const products = [
    {id:'sample-cocoa',title:'Chocolate Protein Bar',category:'Protein Bars',flavor:'Chocolate'},
    {id:'sample-vanilla',title:'Vanilla Crunch Bar',category:'Protein Bars',flavor:'Vanilla'},
    {id:'sample-strawberry',title:'Strawberry Snack Bites',category:'Snacks',flavor:'Strawberry'}
  ];
  const coupons = [{id:'sample-coupon-15',title:'15% off'},{id:'sample-coupon-5',title:'$5 off'}];
  const lastUpdated = '2026-12-03T00:00:00Z';
  const pick = (options,index) => options[index%options.length];
  const levels = ['High','Medium','Low'];
  const batches = [['SAMPLE-BATCH-001',12],['SAMPLE-BATCH-002',15],['SAMPLE-BATCH-003',21]];
  const profiles = batches.flatMap(([batch,size])=>Array(size).fill(batch)).map((batch,index)=>{
    const product=pick(products,index);
    const variant=Math.floor(index/products.length);
    const occasion=pick(['Breakfast','Workout','Office','Family'],variant);
    return {
      firstSeen:index%5===0?3:45+index,
      lastSeen:index%5!==0&&index%7===0?35:2,
      visits:variant%5+1,
      tags:{
        product_category:[product.category],
        specific_product:[product.title],
        flavor_preference:variant%7===0?[product.flavor,'Peanut Butter']:[product.flavor],
        product_attributes:[pick(['High Protein','Low Sugar','Organic'],variant)],
        consumption_occasion:variant%7===0?[occasion,'On-the-go']:[occasion],
        product_pairing_interest:[pick(['Yogurt','Oatmeal','Coffee'],variant)],
        shopping_list_interest:[product.title,product.category,pick(['Yogurt','Oats','Berries'],variant)],
        purchase_intent:[pick(levels,variant)],
        replenishment_cycle:[pick(['Weekly','Biweekly','Monthly'],variant)],
        purchase_history:[pick(['First-time','Repeat Buyer','No Verified Purchase'],variant)],
        subscription_interest:[pick(['Interested','Active Subscriber','Not Subscribed'],index+variant)],
        purchase_channel:[pick(['DTC','Amazon','Both'],variant)],
        price_preference:[pick(['Budget','Mid-range','Premium'],variant)],
        price_sensitivity:[pick(levels,index+variant)],
        coupon_engagement:[pick(levels,index+variant+1)],
        household_size:[pick(['1','2','3–4','5+'],variant)],
        active_time:[pick(['Morning','Afternoon','Evening','Night'],variant)],
        engagement_level:[pick(['Highly Active','Active','Occasional','Dormant'],variant)],
        batch:[batch],
        content_interest:[pick(['Recipes','Fitness','Product Reviews','Lifestyle'],index+variant)],
        recipe_interest:[pick(['Breakfast','Lunch','Dinner','Dessert','Meal Prep'],variant)]
      }
    };
  });
  const contains = (profile,dimension,value) => profile.tags[dimension].includes(value);
  const recommendations = [
    ['high_intent','High Purchase Intent','Households with recent purchase signals.','Purchase Intent is High',p=>contains(p,'purchase_intent','High')],
    ['product_enthusiasts','Product Enthusiasts','Households with recurring product interest.','At least four product interactions',p=>p.visits>=4],
    ['coupon_engaged','Coupon Engaged','Households that engage with offers.','Coupon Engagement is High',p=>contains(p,'coupon_engagement','High')],
    ['replenishment_ready','Replenishment Ready','Households with a sample replenishment signal.','Replenishment Cycle is Weekly',p=>contains(p,'replenishment_cycle','Weekly')],
    ['new_households','New Households','Households with a recent first visit.','First seen in the last 7 days',p=>p.firstSeen<=7],
    ['inactive_households','Inactive Households','Households that have been inactive recently.','Last seen more than 30 days ago',p=>p.lastSeen>30]
  ];
  const catalog={filters:[...new Set(profiles.flatMap(profile=>Object.keys(profile.tags)))].map(id=>{
    const values=[...new Set(profiles.flatMap(profile=>profile.tags[id]||[]))];
    return {id,available:values.length>0,values};
  })};
  function matchesRule(profile,rule) {
    const observed=profile.tags[rule.filter];
    if(!observed?.length||!rule.values?.length)return null;
    const actual=new Set(observed.map(value=>value.toLowerCase()));
    const matches=rule.values.map(value=>actual.has(value.trim().toLowerCase()));
    switch(rule.operator){
      case 'is':
      case 'contains': return matches[0];
      case 'is_not':
      case 'not_contains': return !matches[0];
      case 'any': return matches.some(Boolean);
      case 'all': return matches.every(Boolean);
      case 'none': return !matches.some(Boolean);
      default: return null;
    }
  }
  function matchesExpression(profile,clauses) {
    let unknown=false;
    for(const clause of clauses||[]){
      if(!clause.length)continue;
      const matches=clause.map(rule=>matchesRule(profile,rule));
      if(matches.every(value=>value===true))return true;
      if(!matches.includes(false))unknown=true;
    }
    return unknown?null:false;
  }
  function matchGroup(group,otherHouseholds) {
    const preset=recommendations.find(row=>row[0]===group.recommendation)?.[4];
    const matches=profiles.filter(profile=>group.type==='remaining'?!otherHouseholds.has(profile):
      group.type==='recommended'?preset?.(profile):matchesExpression(profile,group.filters));
    const dimensions=[...(group.filters||[]),...(group.exclusions||[])].flat().map(rule=>rule.filter);
    const covered=profiles.filter(profile=>dimensions.every(dimension=>profile.tags[dimension]?.length)).length;
    const result={id:group.id,matching:matches.length,final:0,excluded:0,covered};
    if(!covered||(group.type==='recommended'&&!preset)){
      return {result:{...result,error:'Not enough data to calculate this audience'},households:[]};
    }
    const households=matches.filter(profile=>{
      const excluded=matchesExpression(profile,group.exclusions);
      if(excluded===true)result.excluded++;
      return excluded===false;
    });
    result.final=households.length;
    return {result,households};
  }
  function preview(groups,eligibleGroups=groups) {
    const needsRemaining=groups.some(group=>group.type==='remaining');
    const scopedGroups=needsRemaining?eligibleGroups:groups;
    const ordinaryGroups=scopedGroups.filter(group=>group.type!=='remaining');
    const ordinaryResults=new Map(ordinaryGroups.map(group=>[group.id,matchGroup(group)]));
    const otherHouseholds=needsRemaining?new Set([...ordinaryResults.values()].flatMap(entry=>entry.households)):undefined;
    const reached=new Set(), overlapping=new Set();
    let matching=0;
    const entries=groups.map(group=>{
      const {result,households}=ordinaryResults.get(group.id)||matchGroup(group,otherHouseholds);
      if(!result.error){
        matching+=result.matching;
        for(const profile of households){
          if(reached.has(profile))overlapping.add(profile);
          reached.add(profile);
        }
      }
      return result;
    });
    return {allMatches:true,groups:entries,matching,unique:reached.size,overlapping:overlapping.size,
      eligible:profiles.length,lastUpdated,previewedAt:new Date().toISOString()};
  }
  function validDestination(experience) {
    if(experience?.destinationType==='product')return products.some(row=>row.id===experience.productId);
    if(experience?.destinationType!=='activity')return false;
    try {
      const url=new URL(experience.url);
      return url.protocol==='https:'&&!url.username&&!url.password;
    }catch{return false;}
  }
  function experienceIssues(groups) {
    const issues=[];
    for(const group of groups){
      const experience=group.experience;
      if(experience?.destinationType?!validDestination(experience):!experience?.couponId){
        issues.push(group.name+' needs a coupon or a valid experience destination.');
      }
      if(experience?.couponId&&!coupons.some(coupon=>coupon.id===experience.couponId)){
        issues.push(group.name+' needs an available sample coupon.');
      }
    }
    return issues;
  }

  window.createAudienceSample = H => {
    let workspace=null;
    const memory=new Map();
    const ready=H.readWorkspaceAccount().then(account=>{workspace=account?.customer?.id??null;}).catch(()=>{});
    const storageKey = key => 'audience.sample.'+workspace+'.'+key;
    const read = (key,fallback) => workspace==null?memory.get(H.channel()+'/'+key)??fallback:H.get(storageKey(key),fallback);
    const save = (key,value) => workspace==null?memory.set(H.channel()+'/'+key,value):H.set(storageKey(key),value);
    const drafts = () => read('campaigns',{});
    return {ready,drafts,getDraft:id=>drafts()[id],saveDraft:campaign=>save('campaigns',{...drafts(),[campaign.id]:campaign}),
      catalog,products,coupons,preview,experienceIssues};
  };
})();
