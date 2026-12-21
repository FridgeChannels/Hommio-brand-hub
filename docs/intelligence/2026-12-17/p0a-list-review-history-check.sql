\set ON_ERROR_STOP on
begin;
do $$
declare
 review record; seen hi.list_product_label; previous bigint; count_checked int:=0;
begin
 for review in select * from hi.list_product_label
  where customer_id=9017 and value_text='vanilla oat bites single pack' order by revision loop
  select * into strict seen from hi.list_label_reviews_at(review.customer_id,review.channel,review.scope_id,greatest(review.available_at,review.verified_at))
   where (object_id,definition_id,source_ref)=(review.object_id,review.definition_id,review.source_ref);
  if seen.id<>review.id or seen.object_revision<>review.object_revision or seen.review_state<>review.review_state then raise exception 'wrong review at availability';end if;
  select revision into previous from hi.list_label_reviews_at(review.customer_id,review.channel,review.scope_id,greatest(review.available_at,review.verified_at)-interval '1 microsecond')
   where (object_id,definition_id,source_ref)=(review.object_id,review.definition_id,review.source_ref);
  if previous is distinct from nullif(review.revision-1,0) then raise exception 'future review leaked';end if;
  if exists(select from hi.list_label_reviews_at(9018,review.channel,review.scope_id,greatest(review.available_at,review.verified_at)))
    or exists(select from hi.list_label_reviews_at(9017,review.channel,review.scope_id,statement_timestamp()+interval '1 day')) then raise exception 'invalid scope or future time';end if;
  count_checked:=count_checked+1;
 end loop;
 if count_checked<5 then raise exception 'missing actual review history';end if;
end $$;
rollback;
