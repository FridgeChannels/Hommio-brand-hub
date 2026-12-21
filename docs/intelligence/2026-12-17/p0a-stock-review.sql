-- Engineering approvals for this fixture. Match the real frozen survey version and exact product.
begin;
select set_config('hommio.stock_card',:'card_sn',true);
do $$ declare card text:=current_setting('hommio.stock_card'); sc uuid; obj uuid; def uuid; row_data record; topic text; amount int:=0;
begin
 if card !~ '^DEMO-P0A-STOCK-[A-Z0-9]{1,14}$' then raise exception 'Invalid local fixture card';end if;
 select s.scope_id,o.id into strict sc,obj from hi.scope s join hi.active_catalog_object o using(customer_id,channel,scope_id)
 join hi.object_revision rev on (rev.customer_id,rev.channel,rev.scope_id,rev.object_id,rev.revision)=(o.customer_id,o.channel,o.scope_id,o.id,o.revision)
 where o.kind='product' and rev.published_fields->>'title'='Vanilla Oat Bites' and (s.customer_id,s.channel,s.store_ref,o.product_id)=(9017,'dtc','hommio-p0a-demo.myshopify.com','90170000-0000-4000-8000-000000000001');
 topic:='household_stock_'||replace(obj::text,'-','');
 insert into hi.definition(customer_id,channel,scope_id,domain,namespace,code,version,subject_kind,data_type,allowed_uses,operators,rule_hash,schema_spec,ttl,valid_from,description)
 values(9017,'dtc',sc,'property','household_stock',topic,1,'card','text',array['analysis'],array['eq'],extensions.digest(topic||'/v1','sha256'),
 jsonb_build_object('objectId',obj,'state','overstocked'),interval '14 days',clock_timestamp(),'Household stock of vanilla oat bites')
 on conflict(customer_id,channel,scope_id,domain,namespace,code,version) do nothing;
 select id into strict def from hi.definition where (customer_id,channel,scope_id,namespace,code,version)=(9017,'dtc',sc,'household_stock',topic,1);
 for row_data in select s.id survey_id,s.revision,q.id question_id,opt,hi.survey_form_digest(shown) form_version
 from jsonb_array_elements(public.hommio_earn_surveys(card,null)) shown
 join public.hommio_survey s on s.id=(shown->>'id')::uuid join public.hommio_survey_question q on q.survey_id=s.id
 cross join lateral unnest(q.options) opt where s.customer_id=9017 and s.channel='dtc' and s.title in ('Household stock check','Update household stock')
 loop
  insert into hi.question_map(customer_id,channel,scope_id,survey_id,question_id,question_rev,option_key,value_code,definition_id,subject_kind,ttl,snapshot_hash,approved_at,reviewed_by)
  values(9017,'dtc',sc,row_data.survey_id,row_data.question_id,row_data.revision,row_data.opt,case row_data.opt when 'We still have enough' then 'still_have_stock' when 'We are ready to restock' then 'ready_to_restock' else 'unsure' end,
  def,'card',interval '14 days',decode(row_data.form_version,'hex'),clock_timestamp(),'local-stock-review');
  amount:=amount+1;
 end loop;
 if amount<>6 then raise exception 'Expected six scoped stock options; found %',amount;end if;
end $$;
commit;
