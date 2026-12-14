(() => {
  'use strict';
  const endpoint = '/api/admin/campaigns';
  const assets = '/brand-ui-assets/';
  const day = 86400000;
  const dateAt = offset => new Date(Date.now() + offset).toISOString();
  const defaultBanner = {imageUrl:assets+'default-banner.webp',alt:'Default Banner'};
  const blueberry = {id:'f04a0000-0000-4000-8000-000000000001',title:'Blueberry Oat Bites', flavor:'Blueberry',
    image:assets+'community-samples/blueberry-hero.webp',altImage:assets+'community-samples/blueberry-bar.webp',
    description:'Blueberry and oat snack bites.'};
  const lemon = {id:'f04a0000-0000-4000-8000-000000000002',title:'Lemon Crunch Bites', flavor:'Lemon',
    image:assets+'community-samples/lemon-hero.webp',altImage:assets+'community-samples/lemon-poster.webp',
    description:'Lemon snack bites with a light crunch.'};
  const sampleRecommendations = [
    {goal:'Weekend tasting', expiresIn:3},
    {goal:'Blueberry fan spotlight', product:blueberry, expiresIn:6},
    {goal:'Lemon crunch feature', product:lemon, expiresIn:9},
  ];
  const batchOne = {id:'f04a0000-0000-4000-8000-000000000003',label:'Sample Batch B01'};
  const batchTwo = {id:'f04a0000-0000-4000-8000-000000000004',label:'Sample Batch B02'};
  const batches = [batchOne,batchTwo];
  const channelCatalog = {
    dtc:{products:[blueberry,lemon],cohorts:[
      {batch:batchOne.id,flavors:['Blueberry'],count:24},
      {batch:batchOne.id,flavors:['Lemon'],count:12},
      {batch:batchTwo.id,flavors:['Blueberry'],count:18},
      {batch:batchTwo.id,flavors:['Lemon'],count:54},
      {batch:batchTwo.id,flavors:[],count:12},
    ]},
    amazon:{products:[lemon,blueberry],cohorts:[
      {batch:batchOne.id,flavors:['Blueberry'],count:12},
      {batch:batchOne.id,flavors:['Lemon'],count:8},
      {batch:batchTwo.id,flavors:['Blueberry'],count:12},
      {batch:batchTwo.id,flavors:['Lemon'],count:28},
    ]},
  };
  const flavorFilter = {key:'flavor_preference',label:'Flavor Preference',multiple:true,
    options:[blueberry,lemon].map(({flavor})=>({value:flavor,label:flavor}))};
  const json = (value,status=200) => Response.json(value,{status});
  const error = (message,status=400) => json({error:message},status);
  const storageKey = channel => 'hommio.banner-mock.v1.'+channel;

  const reach = cohorts => [...cohorts].reduce((sum,cohort)=>sum+cohort.count,0);
  const batchOptions = channel => batches.map(batch=>({...batch,
    count:reach(channelCatalog[channel].cohorts.filter(cohort=>cohort.batch===batch.id))}));

  function matchesRule(cohort, rule) {
    if(rule.filter!==flavorFilter.key || !cohort.flavors.length || !rule.values?.length) return false;
    const matches=rule.values.map(value=>cohort.flavors.includes(value));
    if(rule.operator==='any') return matches.some(Boolean);
    if(rule.operator==='all') return matches.every(Boolean);
    return rule.operator==='none' && !matches.some(Boolean);
  }
  const matchesConditions = (cohort,clauses=[]) => clauses.some(clause=>clause.length && clause.every(rule=>matchesRule(cohort,rule)));

  function estimate(channel, groups) {
    const {cohorts} = channelCatalog[channel];
    const unique = new Set();
    const counts = groups.map(group => {
      const matching = cohorts.filter(cohort=>(group.cardScope==='all' || group.batchIds?.includes(cohort.batch)) &&
        (!group.filters?.length || matchesConditions(cohort,group.filters)));
      const final = matching.filter(cohort=>!matchesConditions(cohort,group.exclusions));
      final.forEach(cohort=>unique.add(cohort));
      return {id:group.id,matching:reach(matching),excluded:reach(matching)-reach(final),final:reach(final)};
    });
    return {unique:reach(unique),groups:counts,estimate:true};
  }

  function suggestAudience(channel, product) {
    const {cohorts}=channelCatalog[channel];
    const ranked=batches.map(batch=>({id:batch.id,matching:reach(cohorts.filter(cohort=>
      cohort.batch===batch.id && cohort.flavors.includes(product.flavor)))}));
    const best=ranked.reduce((first,second)=>second.matching>first.matching?second:first);
    if(!best.matching) return null;
    return {name:product.flavor+' fans',cardScope:'batches',batchIds:[best.id],
      filters:[[{filter:flavorFilter.key,operator:'any',values:[product.flavor]}]]};
  }

  function applyAudience(channel,draft,job,placeholder) {
    const preference=job.brief.audience;
    const product=channelCatalog[channel].products.find(item=>item.id===draft.banner.productId);
    const selectedBatch=batches.find(item=>item.id===preference);
    const target=preference==='all'?{name:'All cards',cardScope:'all',batchIds:[],filters:[]}:
      selectedBatch?{name:selectedBatch.label,cardScope:'batches',batchIds:[selectedBatch.id],filters:[]}:
      !preference && product?suggestAudience(channel,product):null;
    if(!target) return;
    const {destinationType,productId,url,title,detail}=draft.banner;
    const experience=placeholder?.experience || {destinationType,productId,url,title,detail};
    draft.audienceGroups=[{...target,id:placeholder?.id||crypto.randomUUID(),type:'custom',exclusions:[],experience}];
    draft.audienceSummary=estimate(channel,draft.audienceGroups);
    if(!preference) {
      draft.ai.sampleAudienceSuggested=true;
      if(draft.ai.edited) delete draft.ai.edited.audienceGroups;
    }
    job.result.audience=target.name;
  }

  function finish(channel, data, job) {
    const {brief, result} = job;
    const {product, plan} = result;
    const id = crypto.randomUUID();
    const draft = {
      name:plan.name,description:brief.goal,startsAt:brief.startsAt,endsAt:brief.endsAt,priority:3,
      audienceMode:'groups',audienceVersion:'sn-v1',audienceGroups:[],
      banner:{imageUrl:product.image,alt:product.title,destinationType:'product',productId:product.id,
        productTitle:product.title,ctaLabel:plan.cta,title:plan.title,detail:plan.detail},
      ai:{id:job.id,source:job.sampleRecommendation?'recommended':'generated',goal:brief.goal,title:plan.title,
        detail:plan.detail,productTitle:product.title,validUntil:brief.validUntil},
    };
    applyAudience(channel,draft,job);
    data.campaigns.unshift({id,name:draft.name,status:'draft',revision:1,blocks:[],draft,
      startsAt:brief.startsAt,endsAt:brief.endsAt,updatedAt:dateAt(0)});
    Object.assign(job,{campaign_id:id,phase:'ready',step:7});
    if (job.sampleRecommendation) job.state='pending';
  }

  function newJob(channel, values) {
    const products=channelCatalog[channel].products;
    const selected=products.filter(item=>values.products?.includes(item.id));
    const candidates=selected.length?selected:products;
    const goal=values.goal.toLowerCase();
    const product=candidates.find(item=>goal.includes(item.flavor.toLowerCase()))||candidates[0];
    const startsAt=values.startsAt || dateAt(day);
    const brief = {...values,startsAt,endsAt:values.endsAt || new Date(Date.parse(startsAt)+7*day).toISOString()};
    return {id:values.id,brief,phase:'queued',step:0,state:'manual',
      startedAt:Date.now(),result:{product,image:{imageUrl:product.image},
        plan:{name:brief.goal.trim().slice(0,100),objective:brief.goal,title:'Try '+product.title,
          detail:product.description,cta:'Shop now'},
        audience:brief.audience==='all'?'All cards':batches.find(batch=>batch.id===brief.audience)?.label||'Analyzing sample cards'}};
  }

  function read(channel) {
    const stored = localStorage.getItem(storageKey(channel));
    const data = stored ? JSON.parse(stored) : {jobs:[],campaigns:[],defaultBanner};
    if(data.recommendationSamplesSeeded) return data;
    for(const sample of sampleRecommendations) {
      const {goal,product,expiresIn}=sample;
      const existing=data.jobs.find(job=>job.brief.goal===goal && (job.sampleRecommendation ||
        (goal==='Weekend tasting' && job.state!=='manual' && data.campaigns.some(row=>row.id===job.campaign_id))));
      const validUntil=dateAt(expiresIn*day);
      const job=existing||newJob(channel,{id:crypto.randomUUID(),goal,products:product?[product.id]:[],validUntil});
      job.sampleRecommendation=true;
      job.brief.validUntil ||= validUntil;
      job.recommended_at ||= job.sent_at || dateAt(0);
      if(!existing){
        finish(channel,data,job);
        data.jobs.push(job);
      }
    }
    data.recommendationSamplesSeeded=true;
    return data;
  }

  function advance(channel,data) {
    for(const job of data.jobs) {
      if(job.state!=='manual' || !['queued','running'].includes(job.phase)) continue;
      const step=Math.floor((Date.now()-job.startedAt)/500);
      if(step>=7) finish(channel,data,job);
      else Object.assign(job,{phase:'running',step});
    }
  }

  function fillLegacyAudiences(channel,data) {
    for(const row of data.campaigns) {
      const draft=row.draft;
      if(row.status!=='draft' || !draft?.ai || draft.ai.sampleAudienceSuggested) continue;
      const job=data.jobs.find(item=>item.id===draft.ai.id);
      if(!job || job.brief.audience) continue;
      const groups=draft.audienceGroups||[];
      const first=groups[0];
      // Earlier builds saved the autogenerated empty batch when the editor was opened.
      const placeholder=groups.length===1 && first.type==='custom' && first.cardScope==='batches' &&
        !first.batchIds?.length && !first.filters?.length && !first.exclusions?.length &&
        [draft.name,job.result.plan.name].some(name=>first.name===(name||'Banner').slice(0,70)+' · '+first.id.slice(0,8));
      if(groups.length?!placeholder:draft.ai.edited?.audienceGroups) continue;
      applyAudience(channel,draft,job,placeholder?first:null);
      if(draft.ai.sampleAudienceSuggested) row.revision++;
    }
  }

  function aiRequest(channel, data, query, body) {
    const products = channelCatalog[channel].products;
    if (!body && query.has('options')) return json({products,audiences:batches.map(batch=>({key:batch.id,name:batch.label}))});
    if (body?.action==='validate') {
      const banner = body.data?.banner;
      const validProduct = banner?.destinationType==='product' && products.some(p=>p.id===banner.productId);
      const hasDestination = validProduct || (banner?.destinationType==='activity' && /^https:\/\//i.test(banner.url||''));
      return json({checks:[
        {label:'Products and destination',step:2,status:hasDestination?'Passed':'Blocked',
          message:hasDestination?'':'Select an available sample product or destination.'},
        {label:'Banner image',step:2,status:banner?.imageUrl?'Passed':'Blocked'},
      ]});
    }
    const id = body?.id || query.get('id');
    let job = data.jobs.find(item=>item.id===id);
    const rows = jobs=>json({rows:jobs.map(item=>{
      const banner=data.campaigns.find(row=>row.id===item.campaign_id);
      return {...item,bannerName:banner?.draft?.name||banner?.name,bannerStatus:banner?.status};
    })});
    if (!body) return rows(id?data.jobs.filter(item=>item.id===id):data.jobs);
    if (body.action==='create') {
      if (!body.goal?.trim()) return error('Describe what you want customers to do.');
      if (body.audience && body.audience!=='all' && !batches.some(batch=>batch.id===body.audience)) return error('Choose an available sample audience.');
      if (!job) {
        job=newJob(channel,body);
        const {brief}=job;
        const ends=Date.parse(brief.endsAt),starts=Date.parse(brief.startsAt);
        if (!(ends>starts && ends>Date.now())) return error('End time must be after start time and in the future.');
        data.jobs.unshift(job);
      }
      return rows([job]);
    }
    if (!job) return error('Sample recommendation unavailable.',404);
    if (body.action==='regenerate') {
      const {product,plan}=job.result;
      const selectedProduct=products.find(p=>p.id===body.product)||product;
      const values = {
        name:plan.name.slice(0,78)+' · New idea',
        description:'Introduce '+product.title+' to cardholders.',
        title:product.title+' for your next snack break',
        detail:'Discover '+product.title+' in For You.',
        bannerCta:body.previous==='Explore'?'Shop now':'Explore',
        bannerArtwork:{imageUrl:selectedProduct.altImage,alt:selectedProduct.title+' alternate artwork'},
      };
      return Object.hasOwn(values,body.field)?json({value:values[body.field]}):error('Choose a field to regenerate.');
    }
    const draft=data.campaigns.find(row=>row.id===job.campaign_id);
    if (body.action==='discard' && job.sampleRecommendation && job.phase==='ready' &&
      ['pending','adopted'].includes(job.state) && draft?.status==='draft') {
      job.result.discardedAt ||= dateAt(0);
      return rows([job]);
    }
    if (body.action!=='adopt' || !job.sampleRecommendation || job.state!=='pending' ||
      job.phase!=='ready' || draft?.status!=='draft' || Date.parse(job.brief.validUntil)<=Date.now()) {
      return error('Sample recommendation unavailable.',409);
    }
    job.state='adopted';
    return rows([job]);
  }

  function campaignRequest(data, query, body) {
    if (!body) {
      const id=query.get('id');
      return json({campaigns:id?data.campaigns.filter(row=>row.id===id):data.campaigns,defaultBanner:data.defaultBanner});
    }
    const saved=data.campaigns.find(row=>row.id===body.id || (body.data?.creationKey &&
      body.data.creationKey===row.draft?.creationKey));
    if (body.id && !saved) return error('Sample banner unavailable.',404);
    if (saved && body.revision!==saved.revision) return error('Reload the latest sample before saving.',409);
    const row=saved || {id:crypto.randomUUID(),revision:0,blocks:[]};
    const draft=body.data;
    if (body.action==='draft' || body.action==='publish') {
      const {banner, ...fields}=draft;
      const publishing=body.action==='publish';
      Object.assign(row,fields,{draft:publishing?null:draft,status:publishing?'published':'draft',
        blocks:banner?[{block_type:'hero',payload:banner}]:[]});
    } else {
      const states={pause:'paused',resume:'published',end:'ended'};
      if (!saved || !Object.hasOwn(states,body.action)) return error('Sample action unavailable.');
      row.status=states[body.action];
    }
    row.revision++;
    row.updatedAt=dateAt(0);
    if (!saved) data.campaigns.unshift(row);
    return json({id:row.id,revision:row.revision,status:row.status});
  }

  function savedAudiences(data,body) {
    const saved=data.savedAudiences||=[];
    if(body){
      const name=body.name?.trim();
      const {id,cardScope,batchIds,filters,exclusions}=body;
      if(!id || !name || name.length>100 || !['all','batches'].includes(cardScope) || !Array.isArray(batchIds) ||
        !Array.isArray(filters) || !Array.isArray(exclusions) || (cardScope==='batches'&&!batchIds.length))
        return error('Complete the audience name and targeting rules.');
      const rules={cardScope,batchIds,filters,exclusions};
      const previous=saved.find(item=>item.id===id);
      if(previous)return previous.name===name && JSON.stringify(previous.rules)===JSON.stringify(rules)
        ?json(previous):error('Could not confirm this saved audience. Try again.',409);
      const item={id,name,rules,source:'saved',updatedAt:dateAt(0)};
      saved.unshift(item);
      return json(item);
    }
    const history=data.campaigns.flatMap(row=>{
      const groups=row.draft?.audienceGroups?.length?row.draft.audienceGroups:row.audienceGroups||[];
      return groups.flatMap(group=>{
        const {cardScope,batchIds,filters,exclusions}=group;
        const complete=group.type==='custom'&&group.name?.trim()&&['all','batches'].includes(cardScope)&&
          (cardScope==='all'||batchIds?.length)&&[filters,exclusions].every(clauses=>Array.isArray(clauses)&&
            clauses.every(clause=>clause.length&&clause.every(rule=>rule.filter&&rule.operator&&rule.values?.length)));
        return complete?[{id:row.id+'/'+group.id,name:group.name,rules:{cardScope,batchIds,filters,exclusions},
          source:'banner',bannerId:row.id,bannerName:row.draft?.name||row.name,updatedAt:row.updatedAt}]:[];
      });
    });
    return json([...saved,...history].sort((first,second)=>Date.parse(second.updatedAt)-Date.parse(first.updatedAt)));
  }

  function campaignEndpoint(channel, path, query, body) {
    const data=read(channel);
    advance(channel,data);
    fillLegacyAudiences(channel,data);
    const products=channelCatalog[channel].products.map(p=>({...p,image_url:p.image}));
    const slug=path.slice(endpoint.length);
    let response;
    switch(slug) {
      case '': response=campaignRequest(data,query,body); break;
      case '/ai': response=aiRequest(channel,data,query,body); break;
      case '/default-banner':
        if (body) data.defaultBanner={...body,alt:body.alt||'Default Banner',updatedAt:dateAt(0)};
        response=json({defaultBanner:data.defaultBanner}); break;
      case '/counts':
        response=json({counts:Object.fromEntries(data.campaigns.map(c=>[c.id,
          estimate(channel,c.draft?.audienceGroups||c.audienceGroups||[]).unique]))}); break;
      case '/banner-products': response=json({products}); break;
      case '/banner-page': response=json({page:products.find(p=>p.id===query.get('productId'))||null}); break;
      case '/editor': response=json({products,surveys:[],coupons:[]}); break;
      case '/audience': response=json({filters:[flavorFilter],batches:batchOptions(channel)}); break;
      case '/audience/saved': response=savedAudiences(data,body); break;
      case '/audience/coupons': response=json([]); break;
      case '/audience/preview': response=json(estimate(channel,body?.groups||[])); break;
      case '/banner': response=body?.image?json({imageUrl:body.image,alt:body.alt||'Sample banner'}):
        error('Upload a sample image or use the supplied artwork.'); break;
      default: response=error('Use the sample campaign preview in this workspace.',404);
    }
    localStorage.setItem(storageKey(channel),JSON.stringify(data));
    return response;
  }

  const fetchResource=window.fetch.bind(window);
  window.fetch=async (input, init) => {
    const source=input instanceof Request?input.url:input;
    const url=new URL(source,location.href);
    if (url.origin!==location.origin || !url.pathname.startsWith('/api/')) return fetchResource(input,init);
    if (init?.signal?.aborted) throw init.signal.reason;
    if (url.pathname==='/api/auth/me') return json(JSON.parse(document.getElementById('brand-account').textContent));
    if (url.pathname==='/api/brand/identity') return json({brand:{brandName:'Sample Brand'}});
    if (url.pathname==='/api/admin/integration-status') return json({providers:{toki:{status:'disconnected'}}});
    if (url.pathname!==endpoint && !url.pathname.startsWith(endpoint+'/')) return error('Unavailable in the sample workspace.',404);
    const channel=url.searchParams.get('channel')==='amazon'?'amazon':'dtc';
    const body=init?.body ? JSON.parse(init.body) : undefined;
    try {return campaignEndpoint(channel,url.pathname,url.searchParams,body);}
    catch (e) {
      if (e.name==='QuotaExceededError' || e.name==='SecurityError') return error('Browser storage is unavailable for sample changes.',503);
      throw e;
    }
  };
})();
