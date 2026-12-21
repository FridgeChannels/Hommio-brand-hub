-- Local diagnostic for the owner of the h02t-handson test project.
-- Supply customer, channel, sn, since and until as psql variables. No utterance contents returned.
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL TIME ZONE 'Asia/Shanghai';
SELECT e.occurred_at, e.id AS search_event_id, e.properties->>'outcome' AS recorded_outcome,
       e.properties->'result_ids' AS returned_candidates,
       links.receipts_linked_by_business_event, links.interpretation_revisions, clicks.linked_result_opens
FROM public.hommio_event e
CROSS JOIN LATERAL (
  SELECT count(DISTINCT r.id) AS receipts_linked_by_business_event, count(i.id) AS interpretation_revisions
  FROM hi.receipt r
  LEFT JOIN hi.interpretation i
    ON (i.customer_id,i.channel,i.scope_id,i.receipt_id)=(r.customer_id,r.channel,r.scope_id,r.id)
   AND i.available_at <= :'until'::timestamptz
  WHERE (r.customer_id,r.channel,r.business_event)=(e.customer_id,e.channel,e.id)
    AND r.received_at <= :'until'::timestamptz
) links
CROSS JOIN LATERAL (
  SELECT count(*) AS linked_result_opens
  FROM public.hommio_event o
  WHERE (o.customer_id,o.channel,o.sn)=(e.customer_id,e.channel,e.sn)
    AND o.name='quikr_open' AND o.properties->>'search_id'=e.id::text
    AND o.occurred_at BETWEEN e.occurred_at AND :'until'::timestamptz
) clicks
WHERE e.customer_id=:'customer'::bigint AND e.channel=:'channel' AND e.sn=:'sn'
  AND e.name='quikr_search' AND e.occurred_at > :'since'::timestamptz AND e.occurred_at <= :'until'::timestamptz
ORDER BY e.occurred_at,e.id;
ROLLBACK;
