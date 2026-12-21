-- Engineering proofs only, discarded at rollback. A signed-in person is not sufficient to claim a shared card.
begin;
do $$ declare
 sc uuid:='81196562-ac21-40b1-a328-ab0d48025405'; sn_ref text:='DEMO-P0A-COMMERCE'; action uuid:=gen_random_uuid(); x jsonb; panel jsonb;
 person uuid:='90170000-0000-4000-8000-000000008801'; sess uuid; bind uuid; c hi.subject; con uuid; r uuid; proof uuid; link uuid; old hi.permission;
 stamp timestamptz:=statement_timestamp();
begin
 select * into strict c from hi.subject where (customer_id,channel,scope_id,kind,sn)=(9017,'dtc',sc,'card',sn_ref);
 select connection_id into strict con from hi.external_identity where (customer_id,channel,scope_id,id)=(9017,'dtc',sc,'90170000-0000-4000-8000-000000008802');
 select * into old from hi.permission where (customer_id,channel,scope_id,subject_id,purpose)=(9017,'dtc',sc,person,'analysis') order by revision desc limit 1;
 insert into hi.permission(customer_id,channel,scope_id,subject_id,purpose,revision,policy_version,basis_ref,state,effective_at,available_at,expires_at,supersedes)
 values(9017,'dtc',sc,person,'analysis',coalesce(old.revision,0)+1,'p0a-person-analysis-v1',gen_random_uuid(),'allow',stamp,stamp,stamp+interval '1 day',old.id);
 x:=public.hommio_p0a_observe(9017,sn_ref,sc,'demo',action,'quikr_input',stamp,jsonb_build_object('surface','quikr','intent','products','visit',gen_random_uuid()));
 r:=(x->>'receiptId')::uuid;
 panel:=public.hommio_first_profile(9017,sc,'person',person::text,'demo',null);
 if exists(select from jsonb_array_elements(panel->'timeline') a where a->>'id'=action::text) then raise exception 'Shared card automatically claimed';end if;
 insert into hi.subject(customer_id,channel,scope_id,kind,sn,opaque_ref,key_version,started_at,expires_at) values
 (9017,'dtc',sc,'session',sn_ref,extensions.gen_random_bytes(32),1,stamp,stamp+interval '1 day') returning id into sess;
 insert into hi.binding(customer_id,channel,scope_id,session_id,person_id,connection_id,verified_at,expires_at,revision,proof_ref,available_at) values
 (9017,'dtc',sc,sess,person,con,stamp,stamp+interval '1 day',1,gen_random_uuid(),stamp) returning id into bind;
 insert into hi.receipt(customer_id,channel,scope_id,source_kind,source_key,source_revision,occurred_at,received_at,schema_version,environment,digest,expires_at,producer_kind,origin_system,actor_epoch,purpose)
 values(9017,'dtc',sc,'test_confirmation',gen_random_uuid()::text,1,stamp,stamp,1,'demo',extensions.gen_random_bytes(32),stamp+interval '1 day','consumer','hommio',1,'analysis') returning id into proof;
 insert into hi.receipt_attribution(customer_id,channel,scope_id,receipt_id,source_subject_id,person_id,binding_id,proof_receipt_id,proof_kind,revision,state,available_at)
 values(9017,'dtc',sc,r,c.id,person,bind,proof,'person_confirmation',1,'accepted',stamp) returning id into link;
 panel:=public.hommio_first_profile(9017,sc,'person',person::text,'demo',null);
 if not exists(select from jsonb_array_elements(panel->'timeline') a where a->>'id'=action::text and a->>'basis'='attributed_card_event') then raise exception 'Confirmed action missing';end if;
 update hi.receipt_attribution set state='withdrawn',ended_at=stamp where id=link;
 panel:=public.hommio_first_profile(9017,sc,'person',person::text,'demo',null);
 if exists(select from jsonb_array_elements(panel->'timeline') a where a->>'id'=action::text) then raise exception 'Withdrawn action still counted';end if;
end $$;
rollback;
