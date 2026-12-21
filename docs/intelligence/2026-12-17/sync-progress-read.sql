-- Design queries only, run on synthetic input in the companion check.
-- Q1: Read the latest committed, resumable position of exactly one grant and extraction scope.
select generation,to_watermark from hi.sync_batch
where (customer_id,channel,scope_id,connection_id,stream,filter_digest) =
      ($1::bigint,$2::text,$3::uuid,$4::uuid,$5::text,$6::bytea)
  and coverage='complete' and to_watermark is not null
order by generation desc limit 1;

-- Q2: Independent item and coverage decisions. Verified flags are produced by the trusted adapter.
with observation as (
  select * from jsonb_to_record($1::jsonb) as x(usable boolean,coverage text,
    terminal boolean,contiguous boolean,base_matches boolean,next_proven boolean,current_generation boolean,
    stream_addressable boolean,batch_clean boolean,ordering text,has_item boolean,item_verified boolean,archived boolean)
), classified as (
  select observation.*, case
    when usable is not true then 'hold_connection'
    when has_item is false then 'no_item'
    when has_item is not true or item_verified is not true then 'hold_and_reconcile'
    when ordering='same_revision_and_digest' then 'replay'
    when ordering='older' and archived is true then 'reconcile_archive_interval'
    when ordering='older' then 'historical_only'
    when ordering='newer' and archived is true then 'apply_archive'
    when ordering='newer' then 'adopt_verified'
    else 'hold_and_reconcile'
  end as item_action from observation
)
select item_action, (coverage='complete' and terminal and contiguous and base_matches and next_proven
  and current_generation and stream_addressable and batch_clean and
  item_action in ('replay','no_item','historical_only','apply_archive','adopt_verified')) is true as advance
from classified;

-- Q3: All required evidence must exist, match scope and have a positive remaining lifetime.
-- Adapter supplies one deadline per required input, with JSON null for a missing input, never omitting it.
select ($3::boolean is true and $1::timestamptz is not null and jsonb_array_length($2::jsonb)>0 and
  not exists (select from jsonb_array_elements_text($2::jsonb) as d(deadline)
              where deadline is null or deadline::timestamptz <= $1::timestamptz)) is true as usable_now;
