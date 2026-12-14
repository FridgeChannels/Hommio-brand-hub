-- Jobs and in-app recommendations share an identity. Campaign content stays in F14.
create table public.hommio_banner_ai (
 id uuid primary key default gen_random_uuid(),
 customer_id bigint not null,
 channel text not null check(channel in ('dtc','amazon')),
 campaign_id uuid unique references public.hommio_campaign(id) on delete cascade,
 opportunity text,
 brief jsonb not null,
 phase text not null default 'queued' check(phase in ('queued','running','clarify','failed','ready','partial')),
 step smallint not null default 0 check(step between 0 and 7),
 result jsonb not null default '{}',
 problem text,
 state text not null default 'manual' check(state in ('manual','waiting','pending','snoozed','adopted','ignored','expired','covered','cancelled')),
 due_at timestamptz default now(),
 valid_until timestamptz,
 recommended_at timestamptz,
 sent_at timestamptz,
 opened_at timestamptz,
 created_at timestamptz not null default now(),
 version uuid not null default gen_random_uuid(),
 unique(customer_id,channel,opportunity),
 check(sent_at is null or campaign_id is not null),
 check((state='manual')=(valid_until is null))
);
create index hommio_banner_ai_due on public.hommio_banner_ai(due_at) where due_at is not null;
create index hommio_banner_ai_list on public.hommio_banner_ai(customer_id,channel,created_at desc);
alter table public.hommio_banner_ai enable row level security;
revoke all on public.hommio_banner_ai from public,anon,authenticated;
grant select,insert,update on public.hommio_banner_ai to service_role;

create function public.hommio_banner_ai_guard() returns trigger language plpgsql set search_path='' as $$
declare j public.hommio_banner_ai;
begin
 if new.status='draft' then
   if old.draft_payload#>>'{ai,id}' is distinct from new.draft_payload#>>'{ai,id}' then
     raise exception 'Keep the original AI draft identity.' using errcode='55000';
   end if;
   return new;
 end if;
 select * into j from public.hommio_banner_ai where campaign_id=old.id and customer_id=old.customer_id and channel=old.channel for update;
 if not found then raise exception 'Check the linked draft before publishing.' using errcode='55000'; end if;
 if j.valid_until<=now() then raise exception 'Recommendation expired. Create a new campaign.' using errcode='55000'; end if;
 if j.state not in ('adopted','manual') then raise exception 'Review the recommendation before publishing.' using errcode='55000'; end if;
 return new;
end $$;
create trigger hommio_banner_ai_review before update on public.hommio_campaign for each row
 when (old.status='draft' and new.status in ('draft','published') and old.draft_payload ? 'ai')
 execute function public.hommio_banner_ai_guard();
