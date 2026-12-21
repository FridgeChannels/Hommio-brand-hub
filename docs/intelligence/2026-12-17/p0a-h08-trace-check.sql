-- Run after the normal two-page H08 drill. An old interpretation cannot be reused after cancellation.
begin;
do $$
begin
 if exists(select from hi.retrieval where (customer_id,channel,scope_id)=(9017,'dtc','81196562-ac21-40b1-a328-ab0d48025405')
 and (candidate_count<0 or jsonb_typeof(rankings)<>'object' or rankings ?| array['vec','raw','text','email','address'])) then
 raise exception 'Unexpected trace shape'; end if;
 if has_table_privilege('authenticated','hi.retrieval','SELECT') or has_table_privilege('service_role','hi.retrieval','SELECT') then
 raise exception 'Unexpected historical trace reader'; end if;
end $$;
rollback;
