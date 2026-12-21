-- Called only by the scoped list RPC after it locks the original card row and validates the device.
begin;
alter table hi.list_delta add column if not exists recipe_additions_v1 jsonb
 check(recipe_additions_v1 is null or jsonb_typeof(recipe_additions_v1)='array');
comment on column hi.list_delta.recipe_additions_v1 is 'Newly attached, published recipe sources observed at this list change. Null means not evaluated.';

-- The browser uses encodeURIComponent on normalized catalogue names for ingredient slots.
create or replace function hi.recipe_name_slot(label text) returns text language sql immutable strict set search_path='' as $$
 with raw as (select convert_to(hi.list_label_key(label),'UTF8') bytes)
 select 'ingredient-'||string_agg(case when b between 97 and 122 or b between 65 and 90 or b between 48 and 57
 or b in (33,39,40,41,42,45,46,95,126) then chr(b) else '%'||upper(lpad(to_hex(b),2,'0')) end,'' order by i)
 from raw cross join lateral generate_series(0,length(bytes)-1) i cross join lateral (select get_byte(bytes,i) b) q
$$;
revoke all on function hi.recipe_name_slot(text) from public,anon,authenticated,service_role;

create or replace function hi.list_recipe_additions(k bigint,ch text,prior jsonb,following jsonb)
returns jsonb language plpgsql stable set search_path='' set lock_timeout='120ms' as $$
declare additions jsonb;
begin
 if following is null or following='[]'::jsonb or following=prior then return '[]';end if;
 with incoming as (
  select x->>'recipe' recipe,x->>'slot' slot,x->'value' amount,x->>'unit' unit,x->'selectedServings' servings,x->'amountKnown' amount_known,count(*) over(partition by x->>'recipe',x->>'slot') copies
  from jsonb_array_elements(following) x
 ), added as (
  select * from incoming i where copies=1 and jsonb_typeof(amount)='number' and length(slot) between 1 and 1500 and length(unit)<=80
  and not exists(select from jsonb_array_elements(prior) b where (b->>'recipe',b->>'slot')=(i.recipe,i.slot))
 )
 select coalesce(jsonb_agg(jsonb_build_object('recipeId',r.id,'recipeTitle',r.title,'slotKey',encode(extensions.digest(a.slot,'sha256'),'hex'),'ingredientId',ingredient.id,
  'ingredientName',ingredient.name,'value',case when a.amount_known='true'::jsonb then a.amount end,'unit',case when a.amount_known='true'::jsonb then a.unit end,
  'selectedServings',a.servings,'amountKnown',a.amount_known) order by r.id,a.slot),'[]') into additions
 from added a join public.hommio_recipe_channel rc on (rc.customer_id,rc.channel,rc.enabled)=(k,ch,true)
 and rc.recipe_id=case when pg_input_is_valid(a.recipe,'uuid') then a.recipe::uuid end
 join public.hommio_recipe r on r.id=rc.recipe_id and ((r.owner='brand' and r.customer_id=k) or (r.owner='hommio' and r.customer_id is null))
 left join lateral (
  select candidates.id,candidates.name from (
   select i.id,i.name,count(*) over() matches from public.hommio_recipe_ingredient i
   where i.recipe_id=r.id and (hi.recipe_name_slot(i.name)=a.slot or exists(select from unnest(i.aliases) alias where hi.recipe_name_slot(alias)=a.slot)
   or exists(select from public.hommio_product p where (p.customer_id,p.channel)=(k,ch) and a.slot='product-'||p.id::text
    and p.status is distinct from 'archived' and p.status is distinct from 'draft'
    and exists(select from unnest(i.aliases||array[i.name]) n where hi.list_label_key(n)=hi.list_label_key(p.title))
    and exists(select from public.hommio_recipe_product_pairing link join public.hommio_recipe_channel live using(customer_id,channel,recipe_id)
      where (link.customer_id,link.channel,link.product_id,live.enabled)=(k,ch,p.id,true))))
  ) candidates where matches=1
 ) ingredient on true;
 return additions;
exception when lock_not_available then return null;
end $$;
revoke all on function hi.list_recipe_additions(bigint,text,jsonb,jsonb) from public,anon,authenticated,service_role;

create or replace function hi.apply_list_batch(card hi.subject,sess hi.subject,svc hi.permission,route hi.route,
 op uuid, payload jsonb, status_only boolean)
returns jsonb language plpgsql set search_path='' as $$
declare
 receipt hi.receipt; perm hi.permission; now_at timestamptz:=clock_timestamp();
 frozen bytea; result jsonb; snapshot jsonb; change jsonb; child uuid; target uuid; mode text;
 before_row public.hommio_list_item; after_row public.hommio_list_item; committed jsonb;
 mapping jsonb:='[]'; observations jsonb:='[]'; observation jsonb; pos int:=0; delta_action text;
 child_receipt uuid; use_id uuid; seq bigint; captured boolean:=false; def uuid; item_def uuid;
begin
 if op is null then return '{"state":"invalid"}'; end if;
 select * into receipt from hi.receipt r where (r.customer_id,r.channel,r.scope_id,r.environment,r.source_kind,r.source_key,r.source_revision)=
  (card.customer_id,card.channel,card.scope_id,'demo','list_batch',card.id::text||'/'||op,1) for update;
 if receipt.id is not null and (receipt.session_id is distinct from sess.id or receipt.actor_epoch<>card.epoch or receipt.expires_at<=now_at or exists(
   select from hi.tombstone t where (t.customer_id,t.channel,t.scope_id,t.purpose)=(card.customer_id,card.channel,card.scope_id,'service')
    and t.target_digest=extensions.digest(receipt.id::text,'sha256') and t.cut_at<=now_at)) then return '{"state":"unavailable"}'; end if;
 if not status_only then
  if jsonb_typeof(payload->'expected') is distinct from 'object' or jsonb_typeof(payload->'changes') is distinct from 'array' then return '{"state":"invalid"}'; end if;
  if jsonb_array_length(payload->'changes') not between 1 and 60 or
   (select count(distinct v->>'id') from jsonb_array_elements(payload->'changes') v)<>jsonb_array_length(payload->'changes') then return '{"state":"invalid"}'; end if;
  frozen:=extensions.digest(convert_to(jsonb_build_array(1,op,payload)::text,'UTF8'),'sha256');
  if receipt.id is not null and frozen<>receipt.digest then return '{"state":"key_conflict"}'; end if;
 end if;
 select request into committed from public.hommio_list_operation where customer_id=card.customer_id and sn=card.sn and operation_id=op;
 if found then
  if receipt.id is null or committed#>>'{proof,receipt}' is distinct from receipt.id::text or committed#>>'{proof,protocol}' is distinct from 'batch-v2' then return '{"state":"unavailable"}'; end if;
  return committed#>'{proof,outcome}';
 end if;
 if receipt.id is not null then
  select properties into result from hi.fact where customer_id=card.customer_id and channel=card.channel and scope_id=card.scope_id
    and receipt_id=receipt.id and received_at=receipt.received_at and event_name='list_submission_result';
  if found then return result; end if;
 end if;
 if status_only or receipt.id is not null then return '{"state":"unavailable"}'; end if;
 if exists(select from hi.receipt r where (r.customer_id,r.channel,r.scope_id,r.environment,r.source_kind,r.source_key,r.source_revision)=
  (card.customer_id,card.channel,card.scope_id,'demo','list_manual_submit',card.id::text||'/'||op,1)) then return '{"state":"unavailable"}'; end if;
 select id into strict def from hi.definition where customer_id=card.customer_id and channel=card.channel and scope_id=card.scope_id and domain='event'
  and namespace='shopping' and code='list_submission_result' and version=1 and retired_at is null;
 insert into hi.receipt(customer_id,channel,scope_id,source_kind,source_key,source_revision,occurred_at,received_at,schema_version,environment,digest,
   primary_subject,session_id,actor_epoch,purpose,permission_id,expires_at,producer_kind,origin_action_ref,origin_system)
 values(card.customer_id,card.channel,card.scope_id,'list_batch',card.id::text||'/'||op,1,now_at,now_at,1,'demo',frozen,
   card.id,sess.id,card.epoch,'service',svc.id,now_at+interval '12 months','consumer',op::text,'hommio') returning * into receipt;
 insert into hi.receipt_use(customer_id,channel,scope_id,receipt_id,source_subject_id,purpose,permission_id,permission_revision,recorded_at)
 values(card.customer_id,card.channel,card.scope_id,receipt.id,card.id,'service',svc.id,svc.revision,now_at);

 select coalesce(jsonb_object_agg(id,revision),'{}') into snapshot from public.hommio_list_item where customer_id=card.customer_id and sn=card.sn;
 -- The card lock freezes this set. Verify every child before changing any row.
 if snapshot<>payload->'expected' or exists(select from jsonb_array_elements(payload->'changes') c
  where (c->>'action'='add' and snapshot ? (c->>'id'))
    or (c->>'action' in ('edit','remove') and (not snapshot ? (c->>'id') or snapshot->(c->>'id') is distinct from c->'revision'))) then
  result:=jsonb_build_object('state','conflict','receipt',receipt.id,'captured',false);
 else
  for change in select value from jsonb_array_elements(payload->'changes') loop
   target:=(change->>'id')::uuid; mode:=change->>'action'; child:=gen_random_uuid();
   if mode is null or mode not in ('add','edit','remove') then raise exception 'unknown list action' using errcode='22023'; end if;
   select * into before_row from public.hommio_list_item where customer_id=card.customer_id and sn=card.sn and id=target;
   perform public.hommio_edit_list(card.customer_id,card.sn,child,target,mode,change->>'label',(change->>'purchased')::boolean,(change->>'revision')::integer);
   after_row:=null;
   if mode<>'remove' then
    update public.hommio_list_item set kitchen=change->'kitchen' where customer_id=card.customer_id and sn=card.sn and id=target returning * into strict after_row;
   end if;
   delta_action:=case when mode='edit' and before_row.purchased<>after_row.purchased then
       case when after_row.purchased then 'item_checked' else 'item_unchecked' end else mode end;
   mapping:=mapping||jsonb_build_array(jsonb_build_object('operation_id',child,'item_id',target,'ordinal',pos,'action',mode));
   observations:=observations||jsonb_build_array(jsonb_build_object('child',child,'item',target,'ordinal',pos,'action',delta_action,
    'revision',coalesce(after_row.revision,before_row.revision),'before',not before_row.purchased,'after',not after_row.purchased,
    'prior_sources',coalesce(before_row.kitchen->'sources','[]'::jsonb),'following_sources',coalesce(after_row.kitchen->'sources','[]'::jsonb),
    'after_key_v1',encode(extensions.digest(hi.list_label_key(after_row.label),'sha256'),'hex'),
    'before_digest',encode(extensions.digest(before_row.label,'sha256'),'hex'),'after_digest',encode(extensions.digest(after_row.label,'sha256'),'hex')));
   pos:=pos+1;
  end loop;
  insert into public.hommio_list_operation(customer_id,sn,operation_id,request)
   values(card.customer_id,card.sn,op,payload||jsonb_build_object('proof',jsonb_build_object('protocol','batch-v2','children',mapping,'receipt',receipt.id,
    'owner',sess.id,'submission_id',op,'environment','demo','channel',card.channel,'scope_id',card.scope_id,
    'fingerprint_version','v1-hmac-sha256','digest',encode(extensions.hmac(frozen,sess.opaque_ref,'sha256'),'hex'))));
  begin
   select grant_row.* into perm from hi.commerce_permission_at(card.customer_id,card.scope_id,card.id,'analysis','local-list-analysis-v1',now_at) allowed
   join hi.permission grant_row on (grant_row.customer_id,grant_row.channel,grant_row.scope_id,grant_row.id)=
   (allowed.customer_id,allowed.channel,allowed.scope_id,allowed.id) for share of grant_row;
   if perm.id is not null and perm.state='allow' and perm.revoked_at is null and perm.expires_at>now_at then
    select id into strict item_def from hi.definition where (customer_id,channel,scope_id,domain,namespace,code,version)=
     (card.customer_id,card.channel,card.scope_id,'event','shopping','list_item_changed',1) and retired_at is null and valid_from<=now_at;
    seq:=hi.list_sequence_head(card);
    for observation in select value from jsonb_array_elements(observations) loop
     child:=(observation->>'child')::uuid; seq:=seq+1;
     insert into hi.receipt(customer_id,channel,scope_id,source_kind,source_key,source_revision,occurred_at,received_at,schema_version,environment,digest,
      primary_subject,session_id,actor_epoch,purpose,permission_id,expires_at,producer_kind,origin_action_ref,origin_system)
     values(card.customer_id,card.channel,card.scope_id,'list_change',child::text,1,now_at,now_at,1,'demo',extensions.digest(observation::text,'sha256'),
      card.id,sess.id,card.epoch,'analysis',perm.id,least(receipt.expires_at,perm.expires_at),'business',op::text,'hommio') returning id into child_receipt;
     insert into hi.receipt_use(customer_id,channel,scope_id,receipt_id,source_subject_id,purpose,permission_id,permission_revision,recorded_at)
      values(card.customer_id,card.channel,card.scope_id,child_receipt,card.id,'analysis',perm.id,perm.revision,now_at) returning id into use_id;
     insert into hi.list_delta(customer_id,channel,scope_id,receipt_id,sn,operation_id,batch_id,item_id,row_revision,card_sequence,action,before_open,after_open,
      before_digest,after_digest,after_label_key_v1,recipe_additions_v1,child_ordinal,card_subject,route_id,receipt_kind,permission_id,receipt_use_id)
     values(card.customer_id,card.channel,card.scope_id,child_receipt,card.sn,child,op,(observation->>'item')::uuid,(observation->>'revision')::integer,
      seq,observation->>'action',(observation->>'before')::boolean,(observation->>'after')::boolean,decode(observation->>'before_digest','hex'),
      decode(observation->>'after_digest','hex'),decode(observation->>'after_key_v1','hex'),
      hi.list_recipe_additions(card.customer_id,card.channel,observation->'prior_sources',observation->'following_sources'),
      (observation->>'ordinal')::integer,card.id,route.id,'list_change',perm.id,use_id);
     insert into hi.fact(customer_id,channel,scope_id,receipt_id,received_at,event_name,definition_id,action_id,parent_receipt,source_code,properties,validity)
     values(card.customer_id,card.channel,card.scope_id,child_receipt,now_at,'list_item_changed',item_def,child,receipt.id,'registered_card',
      jsonb_build_object('action',observation->'action','item_id',observation->'item','revision',observation->'revision',
       'before_open',observation->'before','after_open',observation->'after','ordinal',observation->'ordinal'),'eligible');
    end loop;
    insert into hi.job(customer_id,channel,scope_id,receipt_id,job_type,dedupe_key,processor_version,input_rev,epoch,priority,status,expires_at)
     values(card.customer_id,card.channel,card.scope_id,receipt.id,'shopping_list_features',card.id::text,'1',seq,card.epoch,0,'queued',least(receipt.expires_at,perm.expires_at));
    set constraints hi.list_delta_customer_id_sn_batch_id_fkey,hi.list_delta_customer_id_sn_operation_id_fkey immediate;
    set constraints hi.list_delta_customer_id_sn_batch_id_fkey,hi.list_delta_customer_id_sn_operation_id_fkey deferred;
    captured:=true;
   end if;
  exception when no_data_found or integrity_constraint_violation or undefined_table or insufficient_privilege or lock_not_available then captured:=false;
  end;
  result:=jsonb_build_object('state','applied','receipt',receipt.id,'captured',captured);
  update public.hommio_list_operation set request=jsonb_set(request,'{proof,outcome}',result) where customer_id=card.customer_id and sn=card.sn and operation_id=op;
 end if;
 begin
  insert into hi.fact(customer_id,channel,scope_id,receipt_id,received_at,event_name,definition_id,source_code,properties,validity,action_id)
  values(card.customer_id,card.channel,card.scope_id,receipt.id,receipt.received_at,'list_submission_result',def,'registered_card',result,
   case when result->>'state'='applied' then 'eligible' else 'rejected' end,op);
 exception when check_violation then if result->>'state'<>'applied' then raise; end if;
 end;
 return result;
end $$;
revoke all on function hi.apply_list_batch(hi.subject,hi.subject,hi.permission,hi.route,uuid,jsonb,boolean) from public,anon,authenticated,service_role;
commit;
