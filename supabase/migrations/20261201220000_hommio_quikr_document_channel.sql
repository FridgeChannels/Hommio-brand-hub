-- One generated guide per brand per channel.
alter table public.hommio_quikr_document add column if not exists channel text;

update public.hommio_quikr_document
set channel = 'dtc'
where channel is null;

alter table public.hommio_quikr_document alter column channel set not null;

alter table public.hommio_quikr_document drop constraint if exists hommio_quikr_document_pkey;

alter table public.hommio_quikr_document
  drop constraint if exists hommio_quikr_document_channel_check;

alter table public.hommio_quikr_document
  add constraint hommio_quikr_document_channel_check check (channel in ('dtc', 'amazon'));

alter table public.hommio_quikr_document
  add primary key (customer_id, channel);
