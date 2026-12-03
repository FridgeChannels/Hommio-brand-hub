-- Select the active campaigns of this card's brand and channel before testing rules.
create index hommio_campaign_published_window
  on public.hommio_campaign (customer_id, channel, ends_at, starts_at)
  where status = 'published';

create index hommio_campaign_rule_owner_kind
  on public.hommio_audience_rule (customer_id, owner_id, kind)
  where owner_type = 'campaign';
