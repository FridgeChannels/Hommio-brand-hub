-- Real local demo account; every mutation rolls back.
begin;
create temp table renewal_card as
select s.id,s.scope_id,s.sn,(j->>'result')::numeric::int as initial_count,(j->>'availableAt')::timestamptz as initial_time
from hi.subject s cross join lateral public.hommio_list_evidence(9017,'dtc',s.id,null) j
where s.customer_id=9017 and s.channel='dtc' and s.sn='DEMO-P0A-QA' and s.kind='card' and j->>'coverage'='known';
create function pg_temp.issue(allow_list boolean) returns void language plpgsql as $$
declare p hi.permission; sources jsonb;
begin
 select * into strict p from hi.permission where subject_id=(select id from renewal_card) and purpose='analysis' order by revision desc limit 1;
 sources:=jsonb_build_object('local-recipe-analysis-v1',gen_random_uuid());
 if allow_list then sources:=sources||jsonb_build_object('local-list-analysis-v1',coalesce(p.source_bases->>'local-list-analysis-v1',p.basis_ref::text));end if;
 insert into hi.permission(customer_id,channel,scope_id,subject_id,purpose,policy_version,basis_ref,revision,effective_at,available_at,expires_at,state,supersedes,source_bases)
 values(9017,'dtc',p.scope_id,p.subject_id,'analysis','source-set-v1',gen_random_uuid(),p.revision+1,clock_timestamp(),clock_timestamp(),p.expires_at,'allow',p.id,sources);
end $$;
create function pg_temp.product_at(cut timestamptz) returns jsonb language sql stable as $$
 select public.hommio_list_demand_at(9017,'hommio-p0a-demo.myshopify.com','DEMO-P0A-QA','90170000-0000-4000-8000-000000000001',cut)
$$;
create temp table renewal_product as select statement_timestamp() as cut,pg_temp.product_at(statement_timestamp()) as original;
select pg_temp.issue(true);
do $$ declare a record; begin
 select * into strict a from renewal_product;
 if coalesce(a.original->>'coverage','unknown')='unknown' or pg_temp.product_at(a.cut) is distinct from a.original then
 raise exception 'Product demand cutoff lost on continuous renewal: % → %',a.original->>'coverage',pg_temp.product_at(a.cut)->>'coverage';end if;
end $$;
do $$ declare c record; cur jsonb; hist jsonb; refreshed jsonb;
begin
 select * into strict c from renewal_card;
 cur:=public.hommio_list_evidence(9017,'dtc',c.id,null);
 hist:=public.hommio_list_evidence(9017,'dtc',c.id,c.initial_time);
 if (cur->>'result')::numeric::int is distinct from c.initial_count or (hist->>'result')::numeric::int is distinct from c.initial_count then raise exception 'Continuing source lost current or historical value: %, %',cur->>'reason',hist->>'reason';end if;
 refreshed:=hi.refresh_list_count(9017,c.scope_id,c.id);
 if refreshed->>'state' is distinct from 'published' then raise exception 'Continuous baseline refresh failed: %',refreshed;end if;
end $$;
do $$ declare c record; req jsonb; hashes jsonb; item uuid:=gen_random_uuid(); op uuid:=gen_random_uuid(); h text:=encode(extensions.gen_random_bytes(32),'hex'); reply jsonb;
begin
 select * into strict c from renewal_card;
 select coalesce(jsonb_object_agg(id,revision),'{}') into hashes from public.hommio_list_item where customer_id=9017 and sn=c.sn;
 req:=jsonb_build_object('expected',hashes,'changes',jsonb_build_array(jsonb_build_object('action','add','id',item,'label','Renewal vanilla','kitchen','{"manual":"","sources":[]}'::jsonb)),'target',item,'intent','add');
 perform public.hommio_manual_list_submit(9017,c.sn,h,'open',null,null,null);
 perform public.hommio_manual_list_submit(9017,c.sn,h,'archive',op,'Renewal vanilla',req);
 reply:=public.hommio_manual_list_submit(9017,c.sn,h,'apply',op,'Renewal vanilla',req);
 if reply->>'state' is distinct from 'applied' then raise exception 'Real list submit failed: %',reply;end if;
end $$;
create temp table renewal_publish as select hi.refresh_list_count(9017,scope_id,id) as result from renewal_card;
do $$ declare c record; reply jsonb; again jsonb;
begin
 select * into strict c from renewal_card;
 select result into strict reply from renewal_publish;
 again:=hi.refresh_list_count(9017,c.scope_id,c.id);
 if reply->>'state' is distinct from 'published' or again->>'feature' is distinct from reply->>'feature'
 or (public.hommio_list_evidence(9017,'dtc',c.id,null)->>'result')::numeric::int is distinct from c.initial_count+1
 or (public.hommio_list_evidence(9017,'dtc',c.id,c.initial_time)->>'result')::numeric::int is distinct from c.initial_count then raise exception 'Cross-revision publication mismatch: % / %',reply,again;end if;
 raise notice 'PASS initial %, increment %, replay and historical %',c.initial_count,c.initial_count+1,c.initial_count;
end $$;
select pg_temp.issue(false);
select pg_temp.issue(true);
do $$ declare c record;
begin
 select * into strict c from renewal_card;
 if pg_temp.product_at((select cut from renewal_product))->>'coverage' is distinct from 'unknown'
 or public.hommio_list_evidence(9017,'dtc',c.id,null)->>'coverage' is distinct from 'unknown'
 or public.hommio_list_evidence(9017,'dtc',c.id,c.initial_time)->>'coverage' is distinct from 'unknown'
 or hi.refresh_list_count(9017,c.scope_id,c.id)->>'state' is distinct from 'needs_checkpoint' then raise exception 'Source interruption resurrected data';end if;
 raise notice 'PASS interrupted source stays unknown after reissue';
end $$;
rollback;
