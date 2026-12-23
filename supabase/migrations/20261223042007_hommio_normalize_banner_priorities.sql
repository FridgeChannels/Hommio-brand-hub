-- Keep every deliverable priority group in its original relative position.
-- Cards take subsets of this order, with campaign ID breaking ties.
do $$
declare
  original_order jsonb;
  new_order jsonb;
begin
  set local lock_timeout = '3s';
  lock table public.hommio_campaign in access exclusive mode;
  select jsonb_agg(ids order by customer_id,channel,priority desc) into original_order
  from (
    select customer_id,channel,priority,jsonb_agg(id order by id) ids
    from public.hommio_campaign
    where status in ('published','paused') and ends_at>now()
    group by customer_id,channel,priority
  ) ranks;

  -- A maintenance correction must not reorder the admin list by updated_at.
  -- Keep optimistic concurrency intact by advancing revision once per changed row.
  if not exists(select 1 from pg_trigger where tgrelid='public.hommio_campaign'::regclass
    and tgname='hommio_touch_campaign' and tgenabled='O') then
    raise exception 'Unexpected campaign revision trigger state';
  end if;
  alter table public.hommio_campaign disable trigger hommio_touch_campaign;
  with eligible as (
    select id,dense_rank() over (w order by priority) as low_rank,
      dense_rank() over (w order by priority desc) as high_rank
    from public.hommio_campaign
    where status in ('published','paused') and ends_at>now()
    window w as (partition by customer_id,channel)
  ), mapped as (
    select c.id,case
      when c.priority between 1 and 5 then c.priority
      when e.low_rank=1 and e.high_rank=1 then 3
      when c.priority<1 then coalesce(e.low_rank,1)
      else 6-coalesce(e.high_rank,1)
    end::integer as level
    from public.hommio_campaign c left join eligible e on e.id=c.id
  ), normalized as (
    select c.id,m.level,case
      when not coalesce(c.draft_payload ? 'priority',false)
        or c.draft_payload->'priority' in ('1','2','3','4','5') then c.draft_payload
      else jsonb_set(c.draft_payload,'{priority}',to_jsonb(case
        when c.draft_payload->>'priority'=c.priority::text then m.level
        else greatest(1,least(5,(c.draft_payload->>'priority')::integer))
      end))
    end as payload
    from public.hommio_campaign c join mapped m on c.id=m.id
  )
  update public.hommio_campaign c
    set priority=n.level,draft_payload=n.payload,revision=c.revision+1
  from normalized n where c.id=n.id
    and (c.priority,c.draft_payload) is distinct from (n.level,n.payload);
  -- Finish the deferred imported-audience validation before altering the table.
  set constraints all immediate;
  alter table public.hommio_campaign enable trigger hommio_touch_campaign;

  select jsonb_agg(ids order by customer_id,channel,priority desc) into new_order
  from (
    select customer_id,channel,priority,jsonb_agg(id order by id) ids
    from public.hommio_campaign
    where status in ('published','paused') and ends_at>now()
    group by customer_id,channel,priority
  ) ranks;
  if original_order is distinct from new_order or exists (
    select 1 from public.hommio_campaign where priority not between 1 and 5
  ) then
    raise exception 'Cannot preserve banner priority groups in five levels';
  end if;
  alter table public.hommio_campaign
    alter column priority set default 3,
    add constraint hommio_campaign_priority_range check (priority between 1 and 5),
    add constraint hommio_campaign_draft_priority_range check (
      not (draft_payload ? 'priority') or draft_payload->'priority' in ('1','2','3','4','5')
    );
end $$;
