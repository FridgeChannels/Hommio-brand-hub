begin;
do $$declare sn constant text:='DEMO-P0A-SAVED'; post constant uuid:='90170000-0000-4000-8000-000000000031';
 a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); c uuid:=gen_random_uuid();reply jsonb;n int;
begin
 -- Normalize the test starting state inside this rollback only.
 perform public.hommio_set_community_save(sn,post,false);
 reply:=public.hommio_demo_community_save(sn,post,true,a);
 if reply->>'changed' is distinct from 'true' or reply->>'saved' is distinct from 'true' then raise exception 'save missing';end if;
 reply:=public.hommio_demo_community_save(sn,post,true,b);
 if reply->>'changed' is distinct from 'false' then raise exception 'no-op counted';end if;
 reply:=public.hommio_demo_community_save(sn,post,false,c);
 if reply->>'changed' is distinct from 'true' or reply->>'saved' is distinct from 'false' then raise exception 'unsave missing';end if;
 perform public.hommio_demo_community_save(sn,post,true,a);
 perform public.hommio_demo_community_save(sn,post,true,b);
 if exists(select from public.hommio_community_save s where s.customer_id=9017 and s.sn='DEMO-P0A-SAVED' and s.post_id=post) then raise exception 'stale retry re-saved';end if;
 if (public.hommio_demo_community_save(sn,post,false,a)->>'conflict') is distinct from 'true' then raise exception 'reused operation accepted';end if;
 if public.hommio_demo_community_save(sn,gen_random_uuid(),true,gen_random_uuid()) is not null then raise exception 'unpublished post accepted';end if;
 select count(*) into n from public.hommio_event e where e.customer_id=9017 and e.sn='DEMO-P0A-SAVED' and e.id in (a,b,c) and e.name in ('community_saved','community_unsaved');
 if n<>2 then raise exception 'expected two real events, found %',n;end if;
end $$;
rollback;
