-- Install before the order receiver. One financial observation supplements its source receipt.
begin;
create table if not exists hi.shop_order_amount (
 customer_id bigint not null, channel text not null, scope_id uuid not null, receipt_id uuid not null,
 digest bytea not null, known_at timestamptz not null default clock_timestamp(), evidence jsonb not null,
 primary key(customer_id,channel,scope_id,receipt_id,digest),
 foreign key(customer_id,channel,scope_id,receipt_id) references hi.receipt(customer_id,channel,scope_id,id) on delete cascade,
 check(jsonb_typeof(evidence)='object' and digest=extensions.digest(evidence::text,'sha256'))
);
alter table hi.shop_order_amount enable row level security;
alter table hi.shop_order_amount force row level security;
revoke all on hi.shop_order_amount from public,anon,authenticated,service_role;

create or replace function hi.valid_order_amounts(a jsonb) returns boolean language plpgsql immutable set search_path='' as $$
declare t jsonb:=a->'total'; tx jsonb; li jsonb; id_pattern constant text:='^[1-9][0-9]{0,19}$';
 price_pattern constant text:='^(0|[1-9][0-9]{0,17})\.[0-9]{2,6}$';
begin
 if jsonb_typeof(a) is distinct from 'object' or not (a ?& array['total','transactions','refundLines'])
 or a-array['total','transactions','refundLines']<>'{}' then return false; end if;
 if t<>'null'::jsonb and (jsonb_typeof(t)<>'object' or (t->>'amount' ~ price_pattern and t->>'currency' ~ '^[A-Z]{3}$') is not true
  or t-array['amount','currency']<>'{}') then return false; end if;
 if jsonb_typeof(a->'transactions')='array' then
  for tx in select value from jsonb_array_elements(a->'transactions') loop
   if jsonb_typeof(tx)<>'object' or (tx->>'id' ~ id_pattern and tx->>'refund' ~ id_pattern and tx->>'amount' ~ price_pattern
    and tx->>'currency' ~ '^[A-Z]{3}$' and tx->>'status' in ('success','pending','failure','error')) is not true
    or tx-array['id','refund','amount','currency','status']<>'{}' then return false;end if;
  end loop;
  if exists(select from jsonb_array_elements(a->'transactions') x group by x->>'id' having count(*)>1) then return false;end if;
 elsif a->'transactions'<>'null' then return false; end if;
 if jsonb_typeof(a->'refundLines')='array' then
  for li in select value from jsonb_array_elements(a->'refundLines') loop
   if jsonb_typeof(li)<>'object' or (li->>'line' ~ id_pattern and li->>'refund' ~ id_pattern and li->>'quantity' ~ '^[1-9][0-9]{0,15}$') is not true
    or jsonb_typeof(li->'quantity')<>'number' or li-array['line','refund','quantity']<>'{}' then return false;end if;
  end loop;
  if exists(select from jsonb_array_elements(a->'refundLines') x group by x->>'refund',x->>'line' having count(*)>1) then return false;end if;
 elsif a->'refundLines'<>'null' then return false;end if;
 return true;
end $$;
revoke all on function hi.valid_order_amounts(jsonb) from public,anon,authenticated,service_role;
commit;

begin;
create or replace function public.hommio_order_amount_detail(p_customer bigint,p_shop text,p_order text,p_person uuid default null,p_as_of timestamptz default null)
returns jsonb language sql stable security definer set search_path='' as $$
 with latest as materialized (
   select v.*,count(*) over() as matches from hi.shop_order_versions(p_customer,p_shop,coalesce(p_as_of,statement_timestamp()),p_order) v
   where p_order ~ '^[1-9][0-9]{0,19}$'
 ), eligible as materialized (
   select v.* from latest v where v.matches=1 and (p_person is null or exists(select from
    hi.person_order_evidence(p_customer,p_shop,p_person,coalesce(p_as_of,statement_timestamp())) e where e.fact_id=v.fact_id))
 ), evidence as (
   select a.evidence from eligible v join hi.shop_order_amount a on
    (a.customer_id,a.channel,a.scope_id,a.receipt_id)=(p_customer,'dtc',v.scope_id,v.receipt_id)
   where a.known_at<=coalesce(p_as_of,statement_timestamp())
 ), fields as (
   select part.key,array_agg(distinct part.value) as choices from evidence e
   cross join lateral jsonb_each(e.evidence) part where part.value<>'null'::jsonb group by part.key
 ), one as (
   select jsonb_object_agg(key,case when cardinality(choices)=1 then choices[1] end) as a,
    coalesce(jsonb_agg(key order by key) filter(where cardinality(choices)>1),'[]'::jsonb) as conflicting from fields
 ),
 successful as (
   select tx->>'currency' as currency,sum((tx->>'amount')::numeric) as amount from one
   cross join lateral jsonb_array_elements(nullif(a->'transactions','null')) tx where tx->>'status'='success' group by 1
 ), items as (
   select li->>'line' as line,sum((li->>'quantity')::numeric) as qty from one
   cross join lateral jsonb_array_elements(nullif(a->'refundLines','null')) li group by 1
 ), mapped as (
   select i.*,l->>'product' as product,l->>'variant' as variant,l->>'quantity' as purchased
   from items i cross join eligible v left join lateral
    (select l from jsonb_array_elements(nullif(v.properties->'lines','null')) l where l->>'id'=i.line) m on true
 )
 select coalesce((select jsonb_build_object(
   'coverage','observed','order',p_order,'sourceAt',v.occurred_at,'state',v.properties->>'status','total',o.a->'total',
   'successfulRefunds',case when jsonb_typeof(o.a->'transactions')='array' then
     case when exists(select from successful) then (select jsonb_object_agg(currency,amount::text) from successful)
       when v.properties->>'status' in ('paid','pending','authorized','partially_paid','voided','expired')
         and jsonb_typeof(o.a->'total')='object' then jsonb_build_object(o.a#>>'{total,currency}','0.00') end end,
   'refundLines',case when jsonb_typeof(o.a->'refundLines')='array' then coalesce((select jsonb_agg(
      jsonb_build_object('line',line,'quantity',qty,'product',case when qty<=purchased::numeric then product end,
       'variant',case when qty<=purchased::numeric then variant end) order by line) from mapped),'[]'::jsonb) end,
   'amountEvidence',case when o.conflicting<>'[]'::jsonb then 'conflict' when o.a is null then 'unknown' else 'observed' end,
   'conflictingFields',o.conflicting)
   from eligible v left join one o on true),jsonb_build_object('coverage','unknown'));
$$;
revoke all on function public.hommio_order_amount_detail(bigint,text,text,uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.hommio_order_amount_detail(bigint,text,text,uuid,timestamptz) to service_role;
notify pgrst,'reload schema';
commit;
