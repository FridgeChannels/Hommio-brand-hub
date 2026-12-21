\set ON_ERROR_STOP on
begin;
do $$ begin
 if public.hommio_list_product_demand(9017,'other-store.myshopify.com','90170000-0000-4000-8000-000000000001') is not null
 then raise exception 'copied product across stores';end if;
end $$;
do $$ declare v jsonb;
begin
 v:=public.hommio_list_product_demand(9017,'hommio-p0a-demo.myshopify.com','90170000-0000-4000-8000-000000000001');
 if v->>'verifiedCards' is distinct from '1' then raise exception 'verified shopping card missing';end if;
end $$;
rollback;
-- Expects the two-device browser drill in its final, one-reopened state.
begin;
do $$
declare
 shop text:='hommio-p0a-demo.myshopify.com';
 vanilla uuid:='90170000-0000-4000-8000-000000000001';
 cocoa uuid:='90170000-0000-4000-8000-000000000002';
 alias text:='Vanilla oat bites single pack';
 actor uuid; v jsonb; cocoa_rev bigint; vanilla_rev bigint; perm uuid;
begin
 select auth_user_id into strict actor from public.customer where id=9017;
 v:=public.hommio_list_product_demand(9017,shop,vanilla);
 if (v->>'productItems',v->>'ingredientCards') is distinct from ('1','1') then raise exception 'unexpected baseline';end if;
 vanilla_rev:=(v->>'catalogRevision')::bigint;
 cocoa_rev:=(public.hommio_list_product_demand(9017,shop,cocoa)->>'catalogRevision')::bigint;
 if public.hommio_review_list_label(9017,shop,cocoa,gen_random_uuid(),alias,'product_name','approved',0,cocoa_rev) is not null then raise exception 'unknown owner accepted';end if;
 if public.hommio_list_product_demand(9018,shop,vanilla) is not null then raise exception 'wrong tenant read';end if;
 if public.hommio_review_list_label(9017,shop,cocoa,actor,alias,'product_name','approved',0,cocoa_rev-1)->>'state' is distinct from 'conflict' then raise exception 'stale catalog';end if;
 if public.hommio_review_list_label(9017,shop,cocoa,actor,alias,'product_name','approved',0,cocoa_rev)->>'state' is distinct from 'saved' then raise exception 'second product approval';end if;
end $$;
do $$
declare
 shop text:='hommio-p0a-demo.myshopify.com';
 vanilla uuid:='90170000-0000-4000-8000-000000000001';
 cocoa uuid:='90170000-0000-4000-8000-000000000002';
 alias text:='Vanilla oat bites single pack';
 actor uuid; v jsonb; cocoa_rev bigint; vanilla_rev bigint; perm uuid;
begin
 select auth_user_id into strict actor from public.customer where id=9017;
 vanilla_rev:=(public.hommio_list_product_demand(9017,shop,vanilla)->>'catalogRevision')::bigint;
 cocoa_rev:=(public.hommio_list_product_demand(9017,shop,cocoa)->>'catalogRevision')::bigint;
 v:=public.hommio_list_product_demand(9017,shop,vanilla);
 if v->>'productCards' is not null or v->>'ingredientCards' is distinct from '1' or v->>'unresolvedCards' is distinct from '1' then raise exception 'ambiguous assignment';end if;
 if public.hommio_review_list_label(9017,shop,cocoa,actor,alias,'product_name','rejected',0,cocoa_rev)->>'state' is distinct from 'conflict' then raise exception 'stale review';end if;
 if public.hommio_review_list_label(9017,shop,cocoa,actor,alias,'product_name','rejected',1,cocoa_rev)->>'state' is distinct from 'saved' then raise exception 'withdraw ambiguity';end if;
 if public.hommio_review_list_label(9017,shop,vanilla,actor,'Rollback only second alias','product_name','approved',0,vanilla_rev)->>'state' is distinct from 'saved' then raise exception 'multiple reviewed names';end if;
end $$;
do $$
declare
 shop text:='hommio-p0a-demo.myshopify.com';
 vanilla uuid:='90170000-0000-4000-8000-000000000001';
 cocoa uuid:='90170000-0000-4000-8000-000000000002';
 alias text:='Vanilla oat bites single pack';
 actor uuid; v jsonb; cocoa_rev bigint; vanilla_rev bigint; perm uuid;
begin
 select auth_user_id into strict actor from public.customer where id=9017;
 vanilla_rev:=(public.hommio_list_product_demand(9017,shop,vanilla)->>'catalogRevision')::bigint;
 cocoa_rev:=(public.hommio_list_product_demand(9017,shop,cocoa)->>'catalogRevision')::bigint;
 if public.hommio_list_product_demand(9017,shop,vanilla)->>'productCards' is distinct from '1' then raise exception 'restored unique label';end if;
 update public.hommio_list_item set label='Unobserved local edit' where customer_id=9017 and sn='DEMO-P0A-QA' and label=alias and not purchased;
end $$;
do $$
declare
 shop text:='hommio-p0a-demo.myshopify.com';
 vanilla uuid:='90170000-0000-4000-8000-000000000001';
 cocoa uuid:='90170000-0000-4000-8000-000000000002';
 alias text:='Vanilla oat bites single pack';
 actor uuid; v jsonb; cocoa_rev bigint; vanilla_rev bigint; perm uuid;
begin
 select auth_user_id into strict actor from public.customer where id=9017;
 vanilla_rev:=(public.hommio_list_product_demand(9017,shop,vanilla)->>'catalogRevision')::bigint;
 cocoa_rev:=(public.hommio_list_product_demand(9017,shop,cocoa)->>'catalogRevision')::bigint;
 v:=public.hommio_list_product_demand(9017,shop,vanilla);
 if v->>'waitingCards' is distinct from '1' or v->>'productCards' is not null then raise exception 'unverified source counted';end if;
 select (hi.list_analysis_permission(s)).id into strict perm from hi.subject s where s.customer_id=9017 and s.kind='card' and s.sn='DEMO-P0A-QA' and (hi.list_analysis_permission(s)).id is not null;
 update hi.permission set revoked_at=statement_timestamp() where id=perm;
end $$;
do $$
declare
 shop text:='hommio-p0a-demo.myshopify.com';
 vanilla uuid:='90170000-0000-4000-8000-000000000001';
 cocoa uuid:='90170000-0000-4000-8000-000000000002';
 alias text:='Vanilla oat bites single pack';
 actor uuid; v jsonb; cocoa_rev bigint; vanilla_rev bigint; perm uuid;
begin
 select auth_user_id into strict actor from public.customer where id=9017;
 vanilla_rev:=(public.hommio_list_product_demand(9017,shop,vanilla)->>'catalogRevision')::bigint;
 cocoa_rev:=(public.hommio_list_product_demand(9017,shop,cocoa)->>'catalogRevision')::bigint;
 v:=public.hommio_list_product_demand(9017,shop,vanilla);
 if v->>'verifiedCards' is distinct from '0' or v->>'productCards' is not null or v->>'ingredientCards' is not null then raise exception 'withdrawn permission counted';end if;
 if has_table_privilege('authenticated','hi.list_product_label','SELECT') or has_table_privilege('service_role','hi.list_product_label','INSERT') or has_function_privilege('anon','public.hommio_list_product_demand(bigint,text,uuid)','execute') then raise exception 'grant too broad';end if;
end $$;
rollback;
