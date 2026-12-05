-- Run against the dedicated hommio-brand-hub-qa project with its DTC fixtures.
-- Lifecycle writes roll back before the final read. The normal workspace is not a fixture.
begin;
set local plpgsql.check_asserts = on;
set local lock_timeout = '3s';
set local statement_timeout = '24s';

do $dtc_acceptance$
declare
  qa_customer_id constant bigint := 824;
  chosen_card text;
  excluded_card text;
  asset text;
  label text := 'QA lifecycle interest '||substring(replace(gen_random_uuid()::text,'-',''),1,12);
  interest text := 'item:'||lower(label);
  item uuid := gen_random_uuid();
  now_start timestamptz := now()-interval '1 hour';
  now_end timestamptz := now()+interval '1 hour';
  live_campaign uuid;
  scheduled_campaign uuid;
  form uuid;
  duplicate_form uuid;
  repeatable_form uuid;
  question uuid;
  original_answer uuid;
  op uuid := gen_random_uuid();
  group_spec jsonb;
  creative jsonb;
  second_creative jsonb;
  form_spec jsonb;
  answer jsonb;
  outcome jsonb;
  list_item jsonb;
  campaign_revision integer;
  form_revision integer;
  live_home jsonb;
  baseline_points integer;
begin
  assert exists(select from customer c where c.id=qa_customer_id and c.nickname='MOSH QA'), 'isolated QA workspace required';
  select sn into strict chosen_card from hommio_list_item where id='278ad57e-b288-488a-8da4-9868f2520d31' and customer_id=qa_customer_id;
  assert exists(select from hommio_card_context(chosen_card) c where c.customer_id=qa_customer_id and c.channel='dtc'), 'eligible QA test card registered';
  select c.sn into strict excluded_card from hommio_card c
  cross join lateral hommio_card_context(c.sn) x
  where c.customer_id=qa_customer_id and c.sn<>chosen_card and x.customer_id=qa_customer_id and x.channel='dtc' limit 1;
  select b->>'imageUrl' into strict asset from jsonb_array_elements(hommio_home(chosen_card)->'banners') b
  where b->>'imageUrl' like 'https://%' limit 1;
  insert into hommio_campaign_banner_asset(customer_id,channel,image_url,product_ids,alt)
  values(qa_customer_id,'dtc',asset,array[]::text[],'QA test Banner')
  on conflict (customer_id,channel,image_url) do nothing;
  select coalesce(sum(points),0) into baseline_points from hommio_point_ledger where (customer_id,sn)=(qa_customer_id,chosen_card);
  insert into hommio_list_item(id,customer_id,sn,label,purchased) values(item,qa_customer_id,chosen_card,label,false);

  group_spec := jsonb_build_array(jsonb_build_object(
    'id',gen_random_uuid(),'name','Matched QA DTC audience','type','custom',
    'filters',jsonb_build_array(jsonb_build_array(jsonb_build_object('filter','shopping_list_interest','operator','any','values',jsonb_build_array(interest)))),
    'exclusions','[]'::jsonb,'experience',jsonb_build_object('destinationType','activity','url','https://example.test/qa-published')));
  creative := jsonb_build_object('creationKey',gen_random_uuid(),'name','QA lifecycle live Banner','priority',90,
    'audienceMode','groups','audienceGroups',group_spec,'startsAt',now_start,'endsAt',now_end,
    'banner',jsonb_build_object('imageUrl',asset,'alt','QA test Banner'));
  outcome := hommio_change_sn_campaign(qa_customer_id,'dtc','draft',null,null,creative);
  live_campaign := (outcome->>'id')::uuid;
  campaign_revision := (outcome->>'revision')::int;
  assert outcome->>'status'='draft', 'campaign draft created';
  assert (hommio_change_sn_campaign(qa_customer_id,'dtc','draft',null,null,creative)->>'id')::uuid=live_campaign, 'draft create retry returns same campaign';
  assert not (hommio_home(chosen_card)->'campaignIds' ? live_campaign::text), 'campaign draft hidden on eligible card';

  outcome := hommio_change_sn_campaign(qa_customer_id,'dtc','publish',live_campaign,campaign_revision,creative);
  campaign_revision := (outcome->>'revision')::int;
  assert outcome->>'status'='published', 'campaign published';
  live_home := hommio_home(chosen_card);
  assert live_home->'campaignIds' ? live_campaign::text, 'eligible card reads the campaign';
  assert not (hommio_home(excluded_card)->'campaignIds' ? live_campaign::text), 'nonmatching DTC card sees no campaign';
  assert exists(select from jsonb_array_elements(live_home->'banners') b
    where b->>'url'='https://example.test/qa-published' and b->>'imageUrl'=asset), 'real card receives correct image and destination';
  assert (hommio_campaign_v11_counts(qa_customer_id,'dtc')->>live_campaign::text)::int=1, 'brand reach reports exactly one card';

  second_creative := creative || jsonb_build_object('name','QA lifecycle changed draft', 'banner',jsonb_build_object('imageUrl',asset,'alt','QA unpublished changes'));
  outcome := hommio_change_sn_campaign(qa_customer_id,'dtc','draft',live_campaign,campaign_revision,second_creative);
  campaign_revision := (outcome->>'revision')::int;
  select c into strict list_item from jsonb_array_elements(hommio_campaign_v11_list(qa_customer_id,'dtc')) c where c->>'id'=live_campaign::text;
  assert list_item->'draft'->>'name'='QA lifecycle changed draft', 'brand refresh sees its saved draft';
  assert not exists(select from jsonb_array_elements(hommio_home(chosen_card)->'banners') b where b->>'alt'='QA unpublished changes'), 'live image metadata unchanged while revising';
  begin
    perform hommio_change_campaign(qa_customer_id+10000,'dtc','pause',live_campaign,campaign_revision,'{}');
    raise exception 'unrelated scope could pause campaign';
  exception when sqlstate 'P0002' then null;
  end;
  outcome := hommio_change_campaign(qa_customer_id,'dtc','pause',live_campaign,campaign_revision,'{}');
  campaign_revision := (outcome->>'revision')::int;
  assert not (hommio_home(chosen_card)->'campaignIds' ? live_campaign::text), 'paused campaign removed on card';
  outcome := hommio_change_campaign(qa_customer_id,'dtc','resume',live_campaign,campaign_revision,'{}');
  assert hommio_home(chosen_card)->'campaignIds' ? live_campaign::text, 'resumed campaign visible on card';
  second_creative := creative || jsonb_build_object('creationKey',gen_random_uuid(),'name','QA lifecycle future Banner',
    'startsAt',now()+interval '1 day','endsAt',now()+interval '2 days');
  scheduled_campaign := (hommio_change_sn_campaign(qa_customer_id,'dtc','publish',null,null,second_creative)->>'id')::uuid;
  assert not (hommio_home(chosen_card)->'campaignIds' ? scheduled_campaign::text), 'future scheduled campaign unavailable before its start';
  select revision into strict campaign_revision from hommio_campaign where id=scheduled_campaign;
  outcome := hommio_change_sn_campaign(qa_customer_id,'dtc','publish',scheduled_campaign,campaign_revision,
    second_creative||jsonb_build_object('priority',98,'startsAt',now_start,'endsAt',now_end));
  live_home := hommio_home(chosen_card);
  assert live_home->'bannerCampaignIds'->>0=scheduled_campaign::text, 'higher priority matching live campaign is first';
  assert live_home->'campaignIds' ? live_campaign::text, 'lower priority remains visible';

  form_spec := jsonb_build_object('creationKey',gen_random_uuid(),'state','draft','title','QA lifecycle survey',
    'startsAt',now_start,'endsAt',now_end,'points',7,'repeatDays',0,
    'audience',jsonb_build_array(jsonb_build_object('kind','dimension','dimensionKey','shopping_list_interest','value',interest)),
    'questions',jsonb_build_array(jsonb_build_object('prompt','Which option works?','required',true,'options',jsonb_build_array('A','B'))));
  outcome := hommio_change_survey(qa_customer_id,'dtc','save',null,null,form_spec);
  form := (outcome->>'id')::uuid;
  form_revision := (outcome->>'revision')::int;
  assert hommio_earn_surveys(chosen_card,form)='[]'::jsonb,'draft survey hidden';
  outcome := hommio_change_survey(qa_customer_id,'dtc','publish',form,form_revision,'{}');
  form_revision := (outcome->>'revision')::int;
  select id into strict question from hommio_survey_question where survey_id=form;
  assert (hommio_earn_surveys(chosen_card,form)->0->>'id')::uuid=form,'eligible card sees published survey';
  assert hommio_earn_surveys(excluded_card,form)='[]'::jsonb,'nonmatching DTC card sees no survey';
  answer := jsonb_build_array(jsonb_build_object('questionId',question,'option','A'));
  assert hommio_submit_earn_survey(chosen_card,form,gen_random_uuid(),jsonb_build_array(jsonb_build_object('questionId',question,'option','INVALID')))->>'state'='invalid','invalid answer rejected';
  outcome := hommio_change_survey(qa_customer_id,'dtc','pause',form,form_revision,'{}');
  form_revision := (outcome->>'revision')::int;
  assert hommio_submit_earn_survey(chosen_card,form,gen_random_uuid(),answer)->>'state'='unavailable','previously opened form cannot submit while paused';
  outcome := hommio_change_survey(qa_customer_id,'dtc','resume',form,form_revision,'{}');
  form_revision := (outcome->>'revision')::int;
  assert hommio_submit_earn_survey(excluded_card,form,gen_random_uuid(),answer)->>'state'='unavailable','nonmatching DTC card cannot submit';

  outcome := hommio_submit_earn_survey(chosen_card,form,op,answer);
  assert outcome=jsonb_build_object('state','completed','points',7),'one submitted survey earns seven points';
  assert hommio_submit_earn_survey(chosen_card,form,op,answer)=outcome,'same operation is idempotent';
  assert hommio_submit_earn_survey(chosen_card,form,gen_random_uuid(),answer)->>'state'='unavailable','new operation cannot submit a nonrepeatable survey';
  assert hommio_earn_surveys(chosen_card,form)='[]'::jsonb,'completed no-repeat survey removed from consumer list';
  assert (select coalesce(sum(points),0) from hommio_point_ledger where (customer_id,sn)=(qa_customer_id,chosen_card))=baseline_points+7,'wallet total increases once';
  select r.id into strict original_answer from hommio_survey_response r where r.survey_id=form and r.question_id=question and r.sn=chosen_card and r.answer='A';
  assert (select count(*) from hommio_event where (customer_id,sn,name)=(qa_customer_id,chosen_card,'complete_survey') and properties->>'survey_id'=form::text)=1,'exactly one completion event for reconciliation';
  outcome := hommio_change_survey(qa_customer_id,'dtc','pause',form,form_revision,'{}');
  form_revision := (outcome->>'revision')::int;
  begin
    perform hommio_change_survey(qa_customer_id,'dtc','save',form,form_revision,form_spec||jsonb_build_object('title','QA attempted history replacement','questions',
      jsonb_build_array(jsonb_build_object('prompt','Replacement?','required',true,'options',jsonb_build_array('C','D')))));
    raise exception 'processed survey history could be overwritten';
  exception when sqlstate '55000' then null;
  end;
  assert exists(select from hommio_survey_response r where r.id=original_answer and r.question_id=question and r.answer='A'),'historic answer unchanged';
  assert exists(select from hommio_survey_question where id=question and prompt='Which option works?'),'historic question unchanged';
  duplicate_form := (hommio_sn_edit_survey(qa_customer_id,'dtc','copy',form,form_revision,jsonb_build_object('creationKey',gen_random_uuid()))->>'id')::uuid;
  assert duplicate_form<>form and exists(select from hommio_survey where id=duplicate_form and lifecycle_state='draft'),'copy is a new draft';
  assert not exists(select from hommio_survey_response where survey_id=duplicate_form),'copy never inherits previous customer answers';
  assert exists(select from hommio_survey_response where id=original_answer),'copy preserves source history';

  outcome := hommio_change_survey(qa_customer_id,'dtc','save',null,null,form_spec||jsonb_build_object(
    'creationKey',gen_random_uuid(),'state','scheduled','title','QA lifecycle repeatable survey','points',4,'maxPoints',6,'repeatDays',1));
  repeatable_form := (outcome->>'id')::uuid;
  select id into strict question from hommio_survey_question where survey_id=repeatable_form;
  answer := jsonb_build_array(jsonb_build_object('questionId',question,'option','B'));
  outcome := hommio_submit_earn_survey(chosen_card,repeatable_form,gen_random_uuid(),answer);
  assert outcome=jsonb_build_object('state','completed','points',4),'first allowed survey interval earns four points';
  assert hommio_submit_earn_survey(chosen_card,repeatable_form,gen_random_uuid(),answer)->>'state'='unavailable','new submit blocked before interval';
  update hommio_survey_response set created_at=now()-interval '25 hours' where survey_id=repeatable_form and sn=chosen_card;
  outcome := hommio_submit_earn_survey(chosen_card,repeatable_form,gen_random_uuid(),answer);
  assert outcome=jsonb_build_object('state','completed','points',2),'allowed repeat respects remaining points cap';
  assert (select coalesce(sum(points),0) from hommio_point_ledger where (customer_id,sn)=(qa_customer_id,chosen_card))=baseline_points+13,'wallet reflects the exact awarded total';
  update hommio_survey set ends_at=now()-interval '1 minute' where id=repeatable_form;
  assert hommio_earn_surveys(chosen_card,repeatable_form)='[]'::jsonb,'expired survey remains unavailable';
  assert (select count(*) from hommio_survey_response r where r.survey_id=repeatable_form and r.sn=chosen_card)=2,'expiry leaves both historic submissions';
end
$dtc_acceptance$;

rollback;
select 'pass' as checks,
  (select count(*) from hommio_campaign where customer_id=824 and channel='dtc' and name like 'QA lifecycle %') as remaining_campaign_fixtures,
  (select count(*) from hommio_survey where customer_id=824 and channel='dtc' and title like 'QA lifecycle %') as remaining_survey_fixtures;
