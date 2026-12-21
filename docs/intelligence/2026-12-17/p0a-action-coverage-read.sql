-- Run via psql in h02t-handson. Current-state rows use the same snapshot as the event counts.
-- Fixture is brand 1 / DTC / SHARED-LOCAL; controls and owner activity coexist. No consumer text returned.
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL TIME ZONE 'Asia/Shanghai';
WITH card_events AS (
  SELECT id, name, occurred_at, properties AS p, properties->>'turn_id' AS turn
  FROM public.hommio_event WHERE (customer_id,channel,sn)=(1,'dtc','SHARED-LOCAL')
), turns AS (
  SELECT turn, count(*) FILTER (WHERE name='quikr_turn_input') AS inputs,
    count(*) FILTER (WHERE name='quikr_turn_reply') AS replies,
    count(*) FILTER (WHERE name='quikr_search') AS searches
  FROM card_events WHERE turn IS NOT NULL GROUP BY turn
), ops AS (
  SELECT operation_id, created_at, request FROM public.hommio_list_operation
  WHERE customer_id=1 AND sn='SHARED-LOCAL'
), items AS (
  SELECT id,label,purchased,revision FROM public.hommio_list_item WHERE customer_id=1 AND sn='SHARED-LOCAL'
), children AS (
  SELECT operation_id, created_at, request->>0 AS item, request->>1 AS act, request->>2 AS label,
         request->>3 AS purchased, request->>4 AS previous_revision
  FROM ops WHERE jsonb_typeof(request)='array'
), actor_window AS (
  -- Owner's second manual trial; exclude the earlier automated control runs.
  SELECT i.turn, i.id, s.p#>>'{intent_trace,ruleIntent}' AS intent, r.p->>'result_count' AS returned
  FROM card_events i JOIN card_events s ON s.turn=i.turn AND s.name='quikr_search'
  JOIN card_events r ON r.turn=i.turn AND r.name='quikr_turn_reply' AND r.p->>'search_id'=s.id::text
  WHERE i.name='quikr_turn_input' AND i.p->>'input'='voice'
    AND i.occurred_at BETWEEN '2026-12-17 19:22:17+08' AND '2026-12-17 19:22:44+08'
)
SELECT jsonb_pretty(jsonb_build_object(
  'observed_at', now(), 'project','h02t-handson','customer_id',1,'channel','dtc','sn','SHARED-LOCAL',
  'event_counts',(SELECT jsonb_object_agg(name,n) FROM (SELECT name,count(*) n FROM card_events GROUP BY name) a),
  'input_modes',(SELECT jsonb_object_agg(mode,n) FROM (SELECT p->>'input' mode,count(*) n FROM card_events WHERE name='quikr_turn_input' GROUP BY 1) a),
  'turns',(SELECT jsonb_build_object('total', count(*),'input_and_reply',count(*) FILTER (WHERE inputs=1 AND replies=1),
    'with_search',count(*) FILTER (WHERE searches>0)) FROM turns),
  'searches_without_turn',(SELECT count(*) FROM card_events WHERE name='quikr_search' AND turn IS NULL),
  'search_hits',(SELECT count(*) FROM card_events WHERE name='quikr_search' AND p->>'outcome'='hit'),
  'clicks_with_valid_search',(SELECT count(DISTINCT s.id) FROM card_events o JOIN card_events s
      ON s.id::text=o.p->>'search_id' AND s.p->'result_ids' ? (o.p->>'candidate_id')
      WHERE o.name='quikr_open' AND s.name='quikr_search'),
  'clicks_from_coupon_reply',(SELECT count(*) FROM card_events o JOIN card_events r ON r.turn=o.turn AND r.name='quikr_turn_reply'
      AND r.p->'result_ids' ? (o.p->>'candidate_id') WHERE o.name='quikr_open' AND o.p->>'candidate_id'='shortcut:coupons'),
  'server_actions',(SELECT jsonb_object_agg(act,n) FROM (SELECT p#>>'{intent_trace,ruleAction}' act,count(*) n
      FROM card_events WHERE name='quikr_search' AND p ? 'intent_trace' GROUP BY 1) a),
  'reply_actions',(SELECT jsonb_object_agg(act,n) FROM (SELECT p->>'action' act,count(*) n FROM card_events WHERE name='quikr_turn_reply' GROUP BY 1) a),
  'list_batches',(SELECT count(*) FROM ops WHERE jsonb_typeof(request)='object' AND request ? 'changes'),
  'list_children',(SELECT jsonb_agg(to_jsonb(c) ORDER BY created_at,operation_id) FROM children c),
  'list_items',(SELECT jsonb_agg(to_jsonb(i) ORDER BY id) FROM items i),
  'shopping_interest',(SELECT jsonb_agg(value ORDER BY value) FROM public.hommio_dimension_value WHERE customer_id=1 AND sn='SHARED-LOCAL' AND dimension_key='shopping_ingredient'),
  'hi_counts',jsonb_build_object('brand_channel_receipts',(SELECT count(*) FROM hi.receipt WHERE customer_id=1 AND channel='dtc'),
    'brand_channel_facts',(SELECT count(*) FROM hi.fact WHERE customer_id=1 AND channel='dtc'),
    'card_list_deltas',(SELECT count(*) FROM hi.list_delta WHERE (customer_id,channel,sn)=(1,'dtc','SHARED-LOCAL')),
    'brand_channel_utterance_sources',(SELECT count(*) FROM hi.utterance_source WHERE customer_id=1 AND channel='dtc')),
  'recipe_read_attempt_rows',(SELECT count(*) FROM public.hommio_recipe_read_attempt WHERE customer_id=1 AND sn='SHARED-LOCAL'),
  'example_groups_card_matches',jsonb_build_object(
    'opened_last_7d',EXISTS (SELECT FROM card_events WHERE name='open_card' AND occurred_at>=now()-interval '7 days'),
    'added_cold_brew_last_7d',EXISTS (SELECT FROM children WHERE act='add' AND lower(btrim(label))='cold brew' AND created_at>=now()-interval '7 days'),
    'pending_cold_brew_now',EXISTS (SELECT FROM items WHERE lower(btrim(label))='cold brew' AND NOT purchased),
    'checked_cold_brew_now',EXISTS (SELECT FROM items WHERE lower(btrim(label))='cold brew' AND purchased),
    'pending_flavor_literal_now',EXISTS (SELECT FROM items WHERE label='风味' AND NOT purchased),
    'owner_voice_unknown_empty_at_least_3',(SELECT count(DISTINCT turn)>=3 FROM actor_window WHERE intent='unknown' AND returned='0')),
  'owner_window_voice_unknown_empty',(SELECT count(DISTINCT turn) FROM actor_window WHERE intent='unknown' AND returned='0')
));
ROLLBACK;
