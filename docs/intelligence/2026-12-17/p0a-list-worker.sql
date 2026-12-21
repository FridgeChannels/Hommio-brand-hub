begin;
create or replace function hi.process_list_count_queue() returns jsonb language plpgsql set search_path='' as $$
declare
 j hi.job; c hi.subject; reply jsonb; mark bigint; covered int;
begin
 if not pg_try_advisory_xact_lock(hashtextextended('hommio-p0a-demo.list-count-worker',2711)) then return '{"state":"busy"}'; end if;
 -- One local active store per tick. Earliest eligible job wins; concurrent workers skip claimed rows.
 select q.* into j from hi.job q join hi.scope sc using(customer_id,channel,scope_id)
 where q.job_type='shopping_list_features' and q.processor_version='1' and q.status in ('queued','retry')
 and q.next_at<=clock_timestamp() and q.expires_at>clock_timestamp() and sc.state='active'
 and (sc.customer_id,sc.channel,sc.store_ref)=(9017,'dtc','hommio-p0a-demo.myshopify.com')
 order by q.next_at,q.created_at limit 1 for update of q skip locked;
 if not found then return '{"state":"idle"}'; end if;
 select * into c from hi.subject where (customer_id,channel,scope_id,id::text,kind,epoch)=(j.customer_id,j.channel,j.scope_id,j.dedupe_key,'card',j.epoch);
 begin
  reply:=hi.refresh_list_count(j.customer_id,j.scope_id,c.id);
 exception when others then
  update hi.job set attempts=attempts+1,status='retry',next_at=clock_timestamp()+interval '1 minute',last_error=sqlstate
  where (customer_id,channel,scope_id,id)=(j.customer_id,j.channel,j.scope_id,j.id);
  return '{"state":"retry"}';
 end;
 if reply->>'state'='published' then
  mark:=(reply->>'watermark')::bigint;
  update hi.job q set status='done',attempts=q.attempts+case when q.id=j.id then 1 else 0 end,
   watermark=reply||jsonb_build_object('coveredThrough',mark,'coalesced',q.id<>j.id),last_error=null
   where (q.customer_id,q.channel,q.scope_id,q.job_type,q.dedupe_key,q.processor_version,q.epoch)=
   (j.customer_id,j.channel,j.scope_id,j.job_type,j.dedupe_key,j.processor_version,j.epoch)
   and q.input_rev<=mark and q.status in ('queued','retry') and q.expires_at>clock_timestamp();
  get diagnostics covered=row_count;
  return reply||jsonb_build_object('jobsCovered',covered);
 end if;
 update hi.job q set attempts=q.attempts+1,last_error=reply->>'state',
  status=case when reply->>'state'='unavailable' then 'cancelled' else 'retry' end,next_at=clock_timestamp()+interval '30 seconds'
  where (q.customer_id,q.channel,q.scope_id,q.job_type,q.dedupe_key,q.processor_version,q.epoch)=
   (j.customer_id,j.channel,j.scope_id,j.job_type,j.dedupe_key,j.processor_version,j.epoch)
  and q.input_rev<=j.input_rev and q.status in ('queued','retry');
 return reply;
end $$;
revoke all on function hi.process_list_count_queue() from public,anon,authenticated,service_role;
commit;
