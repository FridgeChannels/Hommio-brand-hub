-- Convert the multi-hero fixture belonging to the disposable MOSH QA brand.
do $$
declare
  fixture public.hommio_campaign;
  hero record;
  destination jsonb;
  catalog_product uuid;
  target_campaign uuid;
  target_status text;
begin
  select c.* into fixture
  from public.hommio_campaign c
  join public.customer brand on brand.id=c.customer_id
  where c.id='e7736ec4-1772-4d63-bba1-83b844afc64d'
    and c.customer_id=824 and c.channel='dtc'
    and brand.nickname='MOSH · Hommio QA 20261202'
    and exists (
      select from public.hommio_card card
      where card.customer_id=c.customer_id and card.sn='MOSH-QA-2125139D866E6555'
    )
  for update of c;
  if not found then return; end if;

  for hero in
    select b.id,b.payload,row_number() over(order by b.sort,b.id) as position,
           count(*) over() as total
    from public.hommio_content_block b
    where b.customer_id=fixture.customer_id and b.owner_id=fixture.id
      and b.owner_type='campaign' and b.block_type='hero'
    order by b.sort,b.id
  loop
    if hero.total < 2 then exit; end if;
    target_status := fixture.status;
    destination := hero.payload;

    if destination->>'title'='MOSH Munch' then
      -- The sample copied the Peanut Butter Cup destination. Keep the design as a draft.
      target_status := 'draft';
      destination := destination - 'url';
    else
      select p.id into catalog_product
      from public.hommio_product p
      where (p.customer_id,p.channel,p.url)=(fixture.customer_id,fixture.channel,destination->>'url')
        and p.status is distinct from 'draft' and p.status is distinct from 'archived'
      order by p.id limit 1;
      if catalog_product is null then
        destination := destination || jsonb_build_object('destinationType','activity');
      else
        destination := (destination - 'url') ||
          jsonb_build_object('destinationType','product','productId',catalog_product);
      end if;
    end if;

    if hero.position=1 then
      target_campaign := fixture.id;
      update public.hommio_campaign
        set name='MOSH QA · ' || (destination->>'title'), status=target_status
        where id=target_campaign and customer_id=fixture.customer_id;
    else
      insert into public.hommio_campaign(customer_id,channel,name,starts_at,ends_at,status,priority)
        values(fixture.customer_id,fixture.channel,'MOSH QA · ' || (destination->>'title'),
               fixture.starts_at,fixture.ends_at,target_status,fixture.priority-(hero.position-1)::integer)
        returning id into target_campaign;
      insert into public.hommio_audience_rule(customer_id,owner_type,owner_id,kind,box_id,dimension_key,operator,value)
        select customer_id,owner_type,target_campaign,kind,box_id,dimension_key,operator,value
        from public.hommio_audience_rule
        where customer_id=fixture.customer_id and owner_type='campaign' and owner_id=fixture.id;
    end if;
    update public.hommio_content_block set owner_id=target_campaign,payload=destination,sort=0
      where id=hero.id and customer_id=fixture.customer_id;
  end loop;
end $$;
