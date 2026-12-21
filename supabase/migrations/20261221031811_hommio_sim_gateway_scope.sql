-- Only the scoped gateway can use this dispatcher with the publishable project key.
create table sim_access.gateway_access (
 singleton boolean primary key default true check(singleton), key_digest bytea not null check(octet_length(key_digest)=32)
);
revoke all on sim_access.gateway_access from public,anon,authenticated;
create function public.hommio_sim_gateway(operation text, args jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare supplied text:=current_setting('request.headers',true)::jsonb->>'x-hommio-simulation-key';
 sn text:=args->>'p_sn'; token uuid:=(args->>'p_token')::uuid;
begin
 if supplied is null or not exists(select from sim_access.gateway_access where key_digest=sha256(convert_to(supplied,'UTF8'))) then
  raise insufficient_privilege using message='Simulation gateway required';
 end if;
 case operation
 when 'hommio_sim_allowed' then return to_jsonb(public.hommio_sim_allowed(sn,token));
 when 'hommio_sim_enter' then return public.hommio_sim_enter(sn,args->>'p_device',(args->>'p_at')::timestamptz,(args->>'p_request')::uuid);
 when 'hommio_sim_catalog' then return public.hommio_sim_catalog(sn,token);
 when 'hommio_sim_observe' then return to_jsonb(public.hommio_sim_observe(sn,token,(args->>'p_id')::uuid,(args->>'p_ms')::bigint,
  args->>'p_name',args->'p_data',(args->>'p_executed')::timestamptz));
 when 'hommio_sim_shopping' then return public.hommio_sim_shopping(sn,token,(args->>'p_operation')::uuid,(args->>'p_ms')::bigint,args->'p_body',(args->>'p_executed')::timestamptz);
 else raise invalid_parameter_value using message='Unknown simulation operation';
 end case;
end $$;
revoke all on function public.hommio_sim_gateway(text,jsonb) from public,authenticated;
grant execute on function public.hommio_sim_gateway(text,jsonb) to anon;
