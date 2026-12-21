-- Read-only. Set psql variables customer, channel, sn, since and until.
-- Return all observed parts even if a client loses its terminal event or the server write fails.
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL TIME ZONE 'Asia/Shanghai';
WITH scoped AS (
  SELECT id, name, occurred_at, properties, properties->>'turn_id' AS turn_id
  FROM public.hommio_event
  WHERE customer_id=:'customer'::bigint AND channel=:'channel' AND sn=:'sn'
    AND occurred_at >= :'since'::timestamptz AND occurred_at < :'until'::timestamptz
    AND name IN ('quikr_turn_input','quikr_search','quikr_turn_reply','quikr_open')
    AND properties ? 'turn_id'
)
SELECT turn_id, min(occurred_at) AS first_observed,
       jsonb_agg(jsonb_build_object('id',id,'name',name,'received_at',occurred_at,'data',properties)
                 ORDER BY occurred_at,id) AS evidence,
       count(*) FILTER (WHERE name='quikr_turn_input') AS submissions,
       count(*) FILTER (WHERE name='quikr_turn_reply') AS client_replies,
       count(*) FILTER (WHERE name='quikr_open') AS opened_results
FROM scoped GROUP BY turn_id ORDER BY min(occurred_at),turn_id;
ROLLBACK;
