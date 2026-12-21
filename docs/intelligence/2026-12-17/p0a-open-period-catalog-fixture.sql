-- Local structure restoration omitted these seed rows. Values are from the registered audience and Eastern workspace migrations.
begin;
insert into public.hommio_dimension_def(key,label,channels,grain,filterable)
values('active_time','Tap Time Preference',array['dtc','amazon'],'sn',true) on conflict(key) do nothing;
insert into public.hommio_sn_dimension(key,position,choices,multiple,source)
values('active_time',10,array['Morning','Afternoon','Evening','Night'],true,'Observed card-open periods over 30 days, in Eastern Time. Includes direct page opens.')
on conflict(key) do nothing;
commit;
