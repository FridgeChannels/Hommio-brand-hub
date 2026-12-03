alter table public.hommio_recipe add column image_url text;

create table public.hommio_recipe_channel (
  customer_id bigint not null references public.customer(id),
  channel text not null check (channel in ('dtc','amazon')),
  recipe_id uuid not null references public.hommio_recipe(id) on delete cascade,
  enabled boolean not null default true,
  primary key(customer_id,channel,recipe_id)
);
create index hommio_recipe_channel_recipe_idx on public.hommio_recipe_channel(recipe_id);

create table public.hommio_recipe_ingredient (
  id uuid primary key default gen_random_uuid(),
  recipe_id uuid not null references public.hommio_recipe(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 160),
  amount text not null default '',
  aliases text[] not null default '{}',
  position integer not null check (position >= 0),
  unique(recipe_id,position),
  unique(recipe_id,id)
);

create table public.hommio_recipe_product_pairing (
  customer_id bigint not null,
  channel text not null,
  recipe_id uuid not null,
  ingredient_id uuid not null,
  product_id uuid not null,
  hint text not null default '',
  primary key(customer_id,channel,recipe_id,ingredient_id),
  foreign key(customer_id,channel,recipe_id)
    references public.hommio_recipe_channel(customer_id,channel,recipe_id) on delete cascade,
  foreign key(recipe_id,ingredient_id)
    references public.hommio_recipe_ingredient(recipe_id,id) on delete cascade,
  foreign key(product_id,customer_id,channel)
    references public.hommio_product(id,customer_id,channel) on delete cascade
);
create index hommio_recipe_pairing_ingredient_idx on public.hommio_recipe_product_pairing(recipe_id,ingredient_id);
create index hommio_recipe_pairing_product_idx on public.hommio_recipe_product_pairing(product_id,customer_id,channel);

alter table public.hommio_recipe_channel enable row level security;
alter table public.hommio_recipe_ingredient enable row level security;
alter table public.hommio_recipe_product_pairing enable row level security;
revoke all on public.hommio_recipe_channel, public.hommio_recipe_ingredient, public.hommio_recipe_product_pairing from public, anon, authenticated;
grant select, insert, update, delete on public.hommio_recipe_channel, public.hommio_recipe_ingredient, public.hommio_recipe_product_pairing to service_role;

create function public.hommio_recipe_library(p_customer bigint, p_channel text, p_admin boolean)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', r.id, 'title', r.title, 'body', r.body, 'owner', r.owner, 'imageUrl', r.image_url, 'enabled', rc.enabled,
    'ingredients', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', i.name, 'amount', i.amount, 'aliases', i.aliases,
        'hint', rp.hint, 'product', case when p.id is not null then jsonb_build_object(
          'id', p.id, 'title', p.title, 'imageUrl', p.image_url, 'url', p.url, 'price', p.price
        ) end
      ) order by i.position)
      from public.hommio_recipe_ingredient i
      left join public.hommio_recipe_product_pairing rp
        on (rp.customer_id,rp.channel,rp.recipe_id,rp.ingredient_id) = (rc.customer_id,rc.channel,r.id,i.id)
      left join public.hommio_product p
        on (p.id,p.customer_id,p.channel) = (rp.product_id,rc.customer_id,rc.channel)
        and (p_admin or (p.status is distinct from 'draft' and p.status is distinct from 'archived'))
      where i.recipe_id = r.id
    ),'[]'::jsonb)
  ) order by r.title,r.id),'[]'::jsonb)
  from public.hommio_recipe_channel rc
  join public.hommio_recipe r on r.id = rc.recipe_id
    and ((r.owner = 'brand' and r.customer_id = rc.customer_id) or (r.owner = 'hommio' and r.customer_id is null))
  where rc.customer_id = p_customer and rc.channel = p_channel and (rc.enabled or p_admin);
$$;

create function public.hommio_save_recipe_publication(
  p_customer bigint, p_channel text, p_recipe uuid, p_title text, p_body text, p_image_url text,
  p_enabled boolean, p_ingredients jsonb
) returns uuid language plpgsql set search_path = '' as $$
declare
  recipe_key uuid := p_recipe;
  ingredient_key uuid;
  field jsonb;
  line integer := 0;
  shared boolean;
begin
  if jsonb_typeof(p_ingredients) is distinct from 'array' or jsonb_array_length(p_ingredients) not between 1 and 30 then
    raise exception 'Enter at least one ingredient, up to 30';
  end if;
  if recipe_key is not null then
    perform from public.hommio_recipe r join public.hommio_recipe_channel rc on rc.recipe_id = r.id
      where r.id = recipe_key and rc.customer_id = p_customer and rc.channel = p_channel
      and ((r.owner = 'brand' and r.customer_id = p_customer) or (r.owner = 'hommio' and r.customer_id is null))
      for update of r;
    if not found then raise exception 'Recipe is outside this brand and channel'; end if;
    select r.owner = 'hommio' or exists (
      select from public.hommio_recipe_channel rc where rc.recipe_id = r.id
        and (rc.customer_id,rc.channel) <> (p_customer,p_channel)
    ) into shared from public.hommio_recipe r where r.id = recipe_key;
    if shared then
      delete from public.hommio_recipe_channel where
        (customer_id,channel,recipe_id) = (p_customer,p_channel,recipe_key);
      recipe_key := null;
    end if;
  end if;
  if recipe_key is null then
    insert into public.hommio_recipe (customer_id,owner,title,body,image_url)
      values (p_customer,'brand',p_title,p_body,p_image_url) returning id into recipe_key;
  else
    update public.hommio_recipe set title=p_title, body=p_body, image_url=p_image_url where id=recipe_key;
    delete from public.hommio_recipe_ingredient where recipe_id=recipe_key;
  end if;
  insert into public.hommio_recipe_channel (customer_id,channel,recipe_id,enabled)
    values (p_customer,p_channel,recipe_key,p_enabled)
    on conflict (customer_id,channel,recipe_id) do update set enabled=excluded.enabled;
  for field in select value from jsonb_array_elements(p_ingredients) loop
    insert into public.hommio_recipe_ingredient (recipe_id,name,amount,aliases,position) values (
      recipe_key,field->>'name',coalesce(field->>'amount',''),
      array(select jsonb_array_elements_text(coalesce(field->'aliases','[]'::jsonb))),line
    ) returning id into ingredient_key;
    if field->>'productId' is not null then
      insert into public.hommio_recipe_product_pairing (customer_id,channel,recipe_id,ingredient_id,product_id,hint)
      values (p_customer,p_channel,recipe_key,ingredient_key,(field->>'productId')::uuid,coalesce(field->>'hint',''));
    end if;
    line := line+1;
  end loop;
  return recipe_key;
end;
$$;

revoke all on function public.hommio_recipe_library(bigint,text,boolean),
  public.hommio_save_recipe_publication(bigint,text,uuid,text,text,text,boolean,jsonb)
  from public, anon, authenticated;
grant execute on function public.hommio_recipe_library(bigint,text,boolean),
  public.hommio_save_recipe_publication(bigint,text,uuid,text,text,text,boolean,jsonb) to service_role;
