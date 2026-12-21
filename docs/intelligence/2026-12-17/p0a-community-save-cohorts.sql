-- Count cards only in the known, configured store. Missing evidence remains outside positive and negative counts.
with cards as (
 select distinct r.sn from hi.route r join hi.scope s using(customer_id,channel,scope_id)
 where (r.customer_id,r.channel,r.slot,s.scope_kind,s.store_ref)=(9017,'dtc','community.save','store','hommio-p0a-demo.myshopify.com')
 and r.starts_at<=statement_timestamp() and (r.ends_at is null or r.ends_at>statement_timestamp()) and s.state='active'
), per_card as (
 select c.sn,i.post from cards c left join lateral jsonb_array_elements(public.hommio_community_save_report(9017,'dtc',c.sn)->'posts') i(post)
 on i.post->>'postId'='90170000-0000-4000-8000-000000000031'
)
select jsonb_pretty(jsonb_build_object('asOf',statement_timestamp(),'denominator','currently routed engineering cards','routedCards',count(*),
'hasVerifiedSave',count(*) filter(where post->'everSaved'='true'::jsonb),'currentlySaved',count(*) filter(where post->'currentSaved'='true'::jsonb),
'removedAfterSave',count(*) filter(where post->'everSaved'='true'::jsonb and post->'currentSaved'='false'::jsonb and (post->>'unsaves')::bigint>0),
'unknownCurrent',count(*) filter(where post->>'currentSaved' is null))) from per_card;
