-- Exact delta_origin expression with symbolic SQL values. Reference checks and permissions are separate.
with cases(id,receipt_kind,action,operation_id,checkpoint_id,batch_id,child_ordinal,after_open,after_digest,expected) as (values
 ('01 committed','list_change','edit','op',null,null,0,true,'digest',true),
 ('02 missing operation','list_change','edit',null,null,null,0,true,'digest',false),
 ('03 baseline opened','list_baseline','baseline',null,'cp',null,0,true,'digest',true),
 ('04 baseline checked','list_baseline','baseline',null,'cp',null,0,false,'digest',true),
 ('05 fictional operation','list_baseline','baseline','op','cp',null,0,true,'digest',false),
 ('06 missing checkpoint','list_baseline','baseline',null,null,null,0,true,'digest',false),
 ('07 fake batch','list_baseline','baseline',null,'cp','p',0,true,'digest',false),
 ('08 disguised event','list_baseline','edit',null,'cp',null,0,true,'digest',false),
 ('09 no proof','list_baseline','baseline',null,'cp',null,0,true,null,false),
 ('10 unknown state','list_baseline','baseline',null,'cp',null,0,null,'digest',false),
 ('11 wrong ordinal','list_baseline','baseline',null,'cp',null,1,true,'digest',false),
 ('12 checkpoint on event','list_change','edit','op','cp',null,0,true,'digest',false)),
input as (select *,null::text undo_of,null::text before_object,null::boolean before_open,null::text before_digest from cases),
checked as (select id,expected,(
    (receipt_kind='list_change' and checkpoint_id is null and operation_id is not null and action<>'baseline')
    or (receipt_kind='list_baseline' and checkpoint_id is not null and operation_id is null and batch_id is null and action='baseline'
        and child_ordinal=0 and undo_of is null and before_object is null and before_open is null
        and before_digest is null and after_open is not null and after_digest is not null)
  ) actual from input)
select id as test,expected,actual,actual is not distinct from expected as ok from checked order by id;
