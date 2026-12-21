-- Structural counterexamples. All references below exist within one K unless stated otherwise.
-- Symbolic identifiers stand in for UUIDs. Only predicates relevant to each case vary.
with subjects(s,kind,sn) as (values ('a','card','A'),('b','card','B'),('s','session','A')),
permissions(p,s,purpose) as (values ('pa','a','analysis'),('pb','b','analysis'),('pt','a','training'),('ps','s','analysis')),
ops(sn,op) as (values ('A','child'),('A','parent'),('B','other')),
receipts(id,s,p,src,purpose) as (values
 ('r1','a','pa','list_change','analysis'), ('r2','b','pb','list_change','analysis'),
 ('r3','s','ps','list_change','analysis'), ('r4','a','pt','list_change','analysis'),
 ('r5','a',null,'list_change','analysis'), ('r6','a','pa','impression','analysis'),
 ('r7','a','pt','list_change','training')),
cases(test,rid,sn,op,parent,expected) as (values
 ('01 single','r1','A','child',null,true), ('02 batch','r1','A','child','parent',true),
 ('03 other card','r2','A','child',null,false), ('04 session used as card','r3','A','child',null,false),
 ('05 purpose mismatch','r4','A','child',null,false), ('06 no permission','r5','A','child',null,false),
 ('07 wrong source','r6','A','child',null,false), ('08 training only','r7','A','child',null,false),
 ('09 parent of another card','r1','A','child','other',false), ('10 self parent','r1','A','child','child',false),
 ('11 child of another card','r1','A','other',null,false)),
evaluated as (
 select c.*,r.src,r.purpose,r.p,s.kind,s.sn receipt_sn,p.purpose grant_purpose,
 (r.id is not null and s.s is not null and (r.p is null or p.p is not null)
 and exists(select from ops o where (o.sn,o.op)=(c.sn,c.op))) base_pass
 from cases c left join receipts r on r.id=c.rid left join subjects s on s.s=r.s
 left join permissions p on (p.p,p.s)=(r.p,r.s))
, proposed as (
 select *,coalesce(base_pass and src='list_change' and kind='card' and sn=receipt_sn and
   p is not null and purpose='analysis' and grant_purpose=purpose and
   (parent is null or (parent<>op and exists(select from ops o where (o.sn,o.op)=(e.sn,e.parent)))),false) revision_pass
 from evaluated e)
select test,base_pass,revision_pass,expected,revision_pass=expected as ok from proposed order by test;
