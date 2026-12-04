-- Registered QA fixtures. All writes are rolled back.
begin;
do $test$
declare
  brand constant bigint := 824;
  card constant text := 'MOSH-QA-2125139D866E6555';
  other_card constant text := 'MOSH-AMZ-QA-20261203-01';
  facts jsonb;
  catalog jsonb;
  rule jsonb;
  groups jsonb;
  summary jsonb;
begin
  catalog := public.hommio_sn_catalog(brand,'dtc');
  assert jsonb_array_length(catalog)=13, '13 shared dimensions';
  assert not exists(select from jsonb_array_elements(catalog) f
    where f->>'key' in ('purchase_channel','product_category')), 'retired dimensions excluded';
  select public.hommio_sn_facts(brand,'dtc',card) into facts;
  assert facts ? 'shopping_list_interest', 'registered card has its current shopping interests';
  rule := jsonb_build_object('filter','shopping_list_interest','operator','any',
    'values',jsonb_build_array(facts->'shopping_list_interest'->0));
  assert public.hommio_sn_matches(facts,rule), 'registered DTC card matches its actual list';
  assert not public.hommio_sn_matches(public.hommio_sn_facts(brand,'amazon',other_card),rule), 'Amazon card lacks this item';
  assert public.hommio_sn_facts(brand,'amazon',card)='{}', 'channel mismatch';
  assert public.hommio_sn_facts(-1,'dtc',card)='{}', 'brand mismatch';
  assert not public.hommio_sn_matches('{}','{"filter":"household_size","operator":"is_not","values":["1"]}'), 'unknown cannot satisfy negation';
  groups := jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'name','List A','type','custom','filters',jsonb_build_array(jsonb_build_array(rule)),'exclusions','[]'::jsonb));
  groups := groups || jsonb_build_array((groups->0)||jsonb_build_object('id',gen_random_uuid(),'name','List B'));
  summary := public.hommio_sn_preview(brand,'dtc',groups);
  assert (summary->>'unique')::int=1 and (summary->>'overlapping')::int=1 and (summary->>'matching')::int=2, 'both groups match the same registered card';
end
$test$;

-- Exercise the publisher, the consumer entry functions, and loss of evidence atomically.
do $delivery$
declare
  brand constant bigint := 824;
  card constant text := 'MOSH-QA-2125139D866E6555';
  other_card constant text := 'MOSH-AMZ-QA-20261203-01';
  asset text;
  groups jsonb;
  campaign uuid;
  survey uuid;
  source_survey uuid;
  qid uuid;
  op uuid := gen_random_uuid();
  response jsonb;
  value text := 'item:qa sn audience oats';
  item uuid := gen_random_uuid();
begin
  select image_url into strict asset from public.hommio_campaign_banner_asset where customer_id=brand and channel='dtc' limit 1;
  insert into public.hommio_list_item(id,customer_id,sn,label,purchased) values(item,brand,card,'QA SN audience oats',false);
  groups := jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'name','Oats','type','custom','filters',
    jsonb_build_array(jsonb_build_array(jsonb_build_object('filter','shopping_list_interest','operator','any','values',jsonb_build_array(value)))),
    'exclusions','[]'::jsonb,'experience',jsonb_build_object('destinationType','activity','url','https://example.com/oats')));
  groups:=groups||jsonb_build_array((groups->0)||jsonb_build_object('id',gen_random_uuid(),'name','Second matching group'));
  response:=public.hommio_change_sn_campaign(brand,'dtc','publish',null,null,jsonb_build_object('creationKey',gen_random_uuid(),
    'name','QA SN audience oats','priority',3,'audienceMode','groups','audienceGroups',groups,
    'startsAt',now()-interval '1 hour','endsAt',now()+interval '1 hour','banner',jsonb_build_object('imageUrl',asset,'alt','QA oats')));
  campaign:=(response->>'id')::uuid;
  response:=public.hommio_change_survey(brand,'dtc','save',null,null,jsonb_build_object('creationKey',gen_random_uuid(),
    'state','scheduled','title','QA SN oats survey','startsAt',now()-interval '1 hour','endsAt',now()+interval '1 hour',
    'repeatDays',0,'audience',jsonb_build_array(jsonb_build_object('kind','dimension','dimensionKey','shopping_list_interest','value',value)),
    'questions',jsonb_build_array(jsonb_build_object('prompt','Choose one','required',true,'options',jsonb_build_array('A','B')))));
  survey:=(response->>'id')::uuid;
  assert public.hommio_home(card)->'campaignIds' ? campaign::text, 'DTC card sees published campaign';
  assert (select count(*) from jsonb_array_elements_text(public.hommio_home(card)->'bannerCampaignIds') id where id=campaign::text)=2,
    'both banners must identify their campaign when the same SN matches two groups';
  assert not public.hommio_home(other_card)->'campaignIds' ? campaign::text, 'Amazon card cannot see DTC campaign';
  assert exists(select from jsonb_array_elements(public.hommio_earn_surveys(card)) s where s->>'id'=survey::text), 'eligible survey visible';
  assert (public.hommio_campaign_v11_counts(brand,'dtc')->>campaign::text)::integer=1, 'live list reach';
  -- A consumer's submitted, explicitly mapped answer feeds the same card matcher.
  response:=public.hommio_change_survey(brand,'dtc','save',null,null,jsonb_build_object('creationKey',gen_random_uuid(),
    'state','scheduled','title','QA household self-report','startsAt',now()-interval '1 hour','endsAt',now()+interval '1 hour',
    'repeatDays',0,'audience',jsonb_build_array(jsonb_build_object('kind','dimension','dimensionKey','shopping_list_interest','value',value)),
    'questions',jsonb_build_array(jsonb_build_object('prompt','Household size?','required',true,'audienceKey','household_size',
      'options',jsonb_build_array('1','2','3–4','5+')))));
  source_survey:=(response->>'id')::uuid;
  select id into strict qid from public.hommio_survey_question where survey_id=source_survey;
  response:=public.hommio_submit_earn_survey(card,source_survey,op,jsonb_build_array(jsonb_build_object('questionId',qid,'option','3–4')));
  assert response->>'state'='completed','consumer submitted a mapped answer';
  assert public.hommio_sn_matches(public.hommio_sn_facts(brand,'dtc',card),'{"filter":"household_size","operator":"is","values":["3–4"]}'),'household answer bound to its SN';
  assert not public.hommio_sn_matches(public.hommio_sn_facts(brand,'amazon',other_card),'{"filter":"household_size","operator":"is","values":["3–4"]}'),'other card does not inherit answer';
  assert public.hommio_submit_earn_survey(card,source_survey,op,'[]')->>'state'='completed','same operation is idempotent';
  update public.hommio_list_item set purchased=true where id=item;
  assert (public.hommio_campaign_v11_counts(brand,'dtc')->>campaign::text)::integer=0, 'reach follows current evidence';
  assert not public.hommio_home(card)->'campaignIds' ? campaign::text, 'purchased item exits live campaign';
  assert not exists(select from jsonb_array_elements(public.hommio_earn_surveys(card)) s where s->>'id'=survey::text), 'same card exits live survey';
  assert public.hommio_submit_earn_survey(card,survey,gen_random_uuid(),'[]')->>'state'='unavailable','direct submission rechecks eligibility';
  response:=public.hommio_change_campaign(brand,'dtc','publish',campaign,(select revision from public.hommio_campaign where id=campaign),
    jsonb_build_object('name','QA republished to all cards','startsAt',now()-interval '1 hour','endsAt',now()+interval '1 hour',
    'priority',3,'audienceMode','all','audience','[]'::jsonb,'banner',jsonb_build_object('imageUrl',asset,'alt','QA oats',
    'destinationType','activity','url','https://example.com/oats')));
  assert public.hommio_home(card)->'campaignIds' ? campaign::text,'explicitly republished classic target replaces prior group rules';
  assert (response->>'revision')::int=(select revision from public.hommio_campaign where id=campaign),'return current revision';
end
$delivery$;

rollback;
