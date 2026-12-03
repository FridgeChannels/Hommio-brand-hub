-- Existing free-form guide links retain their URL requirement. A named shortcut may
-- use a card destination or have an unpublished service URL.
alter table public.hommio_quikr_link
  add column shortcut text,
  alter column url drop not null,
  add constraint hommio_quikr_link_shortcut_key unique (customer_id, channel, shortcut),
  add constraint hommio_quikr_link_shortcut_check check (
    case
      when shortcut is null then url is not null
      when shortcut in ('products','coupons') then url is null
      when shortcut in ('subscription','tracking','support') then url is null or url ~ '^https://'
      else false
    end
  );
notify pgrst, 'reload schema';
