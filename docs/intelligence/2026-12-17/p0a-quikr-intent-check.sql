begin;
select set_config('hommio.test_sn',:'card_sn',true);
do $$declare sc uuid; o uuid; got jsonb; val record;
begin
 select s.scope_id into strict sc from hi.subject s where s.sn=current_setting('hommio.test_sn') and s.kind='card' and s.customer_id=9017;
 for val in select * from (values
 ('I want to buy the vanilla oat bites again.','ready_to_reorder','resolved'),
 ('How should I prepare the vanilla oat bites?','needs_guidance','resolved'),
 ('How do I use it?','needs_guidance','resolved'),('I no longer want to reorder it.','ready_to_reorder','retracted'),
 ('My question is resolved.','needs_guidance','retracted'),('Do you have vanilla flavor?',null,'unknown'),
 ('If it goes on sale I want to buy it again.',null,'unknown'),('I do not want to buy the vanilla oat bites again.',null,'unknown'),
 ('Does my friend want to reorder it?',null,'unknown'),('I want to buy it again and need help.',null,'unknown')) t(words,intent,state)
 loop
 got:=hi.quikr_explicit_need(9017,'dtc',sc,val.words);
 if got->>'intent' is distinct from val.intent or got->>'state' is distinct from val.state then raise exception 'Explicit intent mismatch for %: %',val.words,got;end if;
 if val.words like '%the vanilla oat bites%' and val.state='resolved' and got->>'objectId' is null then raise exception 'Missing approved product basis';end if;
 end loop;
end $$;
rollback;
