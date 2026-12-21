do $$begin
 if public.hommio_quikr_asr(9017,'dtc','DEMO-P0A-PURPOSE-QMXU367T2','0ff6b970-62fa-4ba5-b22d-9145a11828bc',repeat('1',64),'poll',null,null,null)->>'state'
 is distinct from 'unavailable' then raise exception 'Old material must stay unavailable';end if;
end $$;
