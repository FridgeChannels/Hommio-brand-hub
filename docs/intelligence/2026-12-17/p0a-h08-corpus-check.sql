-- Deterministic engineering fixture. Changes are visible only inside this transaction.
begin;
do $$
declare
 k constant bigint:=9017; sc constant uuid:='81196562-ac21-40b1-a328-ab0d48025405';
 initial_count integer; c hi.concept%rowtype;
begin
 select count(*) into initial_count from hi.shadow_document where customer_id=k and scope_id=sc and builder in('recipe-title/v1','category-label/v1');
 if initial_count<>2 then raise exception 'Expected two reviewed recipe/category fixture documents, found %',initial_count; end if;
 select * into strict c from hi.concept where customer_id=k and scope_id=sc and namespace='local-h08-engineering' and code='oat-snacks';
 update hi.concept set retired_at=statement_timestamp() where id=c.id;
 if exists(select from hi.shadow_document where customer_id=k and scope_id=sc and builder='category-label/v1') then raise exception 'Retired category'; end if;
 update public.hommio_recipe_channel set enabled=false where (customer_id,channel,recipe_id)=(k,'dtc','90170000-0000-4000-8000-000000000021');
 if exists(select from hi.shadow_document where customer_id=k and scope_id=sc and builder='recipe-title/v1') then raise exception 'Disabled recipe'; end if;
 if has_table_privilege('anon','hi.shadow_document','SELECT') or has_table_privilege('service_role','hi.embedding','SELECT') then raise exception 'Unexpected reader'; end if;
end $$;
rollback;
