begin;
do $$
declare sc constant uuid:='81196562-ac21-40b1-a328-ab0d48025405'; obj uuid; step_id uuid;
begin
 select object_id into strict obj from hi.shadow_document where scope_id=sc and builder='recipe-title/v1' and clean_text='Vanilla overnight oats';
 select id into strict step_id from hi.shadow_document where scope_id=sc and object_id=obj and builder='recipe-step/v1'
 and clean_text='Mix oats with milk and chill overnight.';
 if (select count(distinct object_id) from hi.shadow_document where scope_id=sc and object_id=obj)<>1 then raise exception 'Parent identity';end if;
 update hi.document set withdrawn_at=statement_timestamp() where scope_id=sc and id=step_id;
 if exists(select from hi.shadow_document where scope_id=sc and id=step_id) or
 not exists(select from hi.shadow_document where scope_id=sc and object_id=obj and builder='recipe-title/v1') then raise exception 'Individual chunk withdrawal';end if;
 update public.hommio_recipe set body='A changed title-independent step.' where id='90170000-0000-4000-8000-000000000021';
 if exists(select from hi.shadow_document where scope_id=sc and object_id=obj) then raise exception 'Changed source remained available';end if;
end $$;
rollback;
