-- Registered-card reads and brand operations use the server service role after resolving tenant or card identity.
set local lock_timeout='5s';

alter table public.hommio_card enable row level security;
alter table public.hommio_box enable row level security;
alter table public.hommio_order_channel enable row level security;
alter table public.hommio_campaign enable row level security;
alter table public.hommio_content_block enable row level security;
alter table public.hommio_survey enable row level security;
alter table public.hommio_survey_question enable row level security;
alter table public.hommio_survey_response enable row level security;
alter table public.hommio_audience_rule enable row level security;
alter table public.hommio_dimension_def enable row level security;
alter table public.hommio_dimension_value enable row level security;
alter table public.hommio_list_item enable row level security;
alter table public.hommio_product enable row level security;

revoke all on table public.hommio_card,public.hommio_box,public.hommio_order_channel,public.hommio_campaign,
  public.hommio_content_block,public.hommio_survey,public.hommio_survey_question,public.hommio_survey_response,
  public.hommio_audience_rule,public.hommio_dimension_def,public.hommio_dimension_value,
  public.hommio_list_item,public.hommio_product from public,anon,authenticated;
grant select,insert,update,delete on table public.hommio_card,public.hommio_box,public.hommio_order_channel,public.hommio_campaign,
  public.hommio_content_block,public.hommio_survey,public.hommio_survey_question,public.hommio_survey_response,
  public.hommio_audience_rule,public.hommio_dimension_def,public.hommio_dimension_value,
  public.hommio_list_item,public.hommio_product to service_role;
