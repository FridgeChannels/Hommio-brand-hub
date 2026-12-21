-- Synthetic consumer operations. No table, event emission or business function call.
-- t denotes order observed by the worker. seq is the card lock sequence assigned at commit.
-- src = (K, card, parent or operation, ordinal, item). digest describes an immutable payload.
with stream(t,brand,channel,scope,card,op,ord,item,seq,kind,concept,is_open,epoch,digest) as (values
 (1,1,'dtc','home','A','op1',0,'i1',1,'commit','cold',true,1,'a'),
 (2,1,'dtc','home','A','batch',0,'i2',2,'commit','cold',true,1,'b'),
 (3,1,'dtc','home','A','batch',0,null,2,'parent',null,null,1,'p'),
 (4,1,'dtc','home','A','batch',0,'i2',2,'commit','cold',true,1,'b'),
 (5,1,'dtc','home','A','batch',0,'i2',2,'commit','cold',false,1,'bad'),
 (6,1,'dtc','home','A','op3',0,'i1',3,'commit','cold',false,1,'c'),
 (7,1,'dtc','home','A','op4',0,'i2',4,'commit',null,null,1,'d'),
 (8,1,'dtc','home','A','op5',0,'i1',5,'commit','cold',true,1,'e'),
 (9,1,'dtc','home','A','op6',0,'i1',6,'commit','tea',true,1,'f'),
 (10,1,'dtc','home','A','op7',0,'i1',7,'commit','cold',true,1,'g'),
 (11,1,'dtc','home','A','void',0,'i3',8,'rollback','cold',true,1,'h'),
 (12,1,'dtc','home','A','lost',0,'i3',8,'409','cold',true,1,'i'),
 (13,1,'dtc','home','B','op1',0,'i1',1,'commit','tea',true,1,'j'),
 (14,2,'dtc','home','A','op1',0,'i1',1,'commit','tea',true,1,'k'),
 (15,1,'amazon','home','A','op1',0,'i1',1,'commit','tea',true,1,'l'),
 (16,1,'dtc','shop2','A','op1',0,'i1',1,'commit','tea',true,1,'m'),
 (17,1,'dtc','home','A','op9',0,'i1',9,'commit','cold',false,1,'n'),
 (18,1,'dtc','home','A','op8',0,'i1',8,'commit','cold',true,1,'o'),
 (19,1,'dtc','home','A','pair',0,'i4',10,'commit','cold',true,1,'q'),
 (19,1,'dtc','home','A','pair',1,'i5',11,'commit','cold',true,1,'r'),
 (20,1,'dtc','home','A','pair',0,'i4',10,'commit','cold',true,1,'q'),
 (22,1,'dtc','home','A','old',0,'i6',12,'commit','cold',true,1,'t'),
 (23,1,'dtc','home','A','new',0,'i7',13,'commit','cold',true,2,'u')),
-- Replay across a UTC month boundary for t19/20. No calendar column participates in the key.
ranked as (select *,row_number() over k rn,first_value(digest) over k d0,
 case when t<20 then date '2026-12-31' else date '2027-01-01' end as utc_day
 from stream where kind='commit' window k as (partition by brand,channel,scope,card,op,ord,item order by t)),
checks(t,label,epoch,allowed,expected) as (values
 (1,'add one',1,true,1),(2,'add second',1,true,2),(3,'parent ignored',1,true,2),
 (4,'retry ignored',1,true,2),(5,'different payload rejected',1,true,2),
 (6,'check first',1,true,1),(7,'remove second',1,true,0),(8,'uncheck first',1,true,1),
 (9,'rename away',1,true,0),(10,'rename back',1,true,1),(11,'rollback',1,true,1),(12,'conflict',1,true,1),
 (13,'other card',1,true,1),(14,'other tenant',1,true,1),(15,'other channel',1,true,1),(16,'other store',1,true,1),
 (17,'newer state',1,true,0),(18,'late older state',1,true,0),
 (19,'two changes in batch',1,true,2),(20,'cross month retry',1,true,2),
 (21,'revoked - unknown',1,false,null),(22,'stale epoch ignored after regrant',2,true,null),
 (23,'new epoch, observed items only',2,true,1)),
snapshot as (
 select c.*,case when c.allowed and agg.n>0 then agg.open_cold end actual
 from checks c cross join lateral (
 select count(*) n,count(*) filter(where concept='cold' and is_open) open_cold from (
 select distinct on (item) item,concept,is_open from ranked r
 where r.t<=c.t and r.rn=1 and (brand,channel,scope,card,r.epoch)=(1,'dtc','home','A',c.epoch)
 order by item,seq desc) latest) agg),
results as (select t,label,expected,actual from snapshot
 union all select 24,'same digest replays',2,count(*) from ranked where rn>1 and d0=digest
 union all select 25,'different digest conflicts',1,count(*) from ranked where rn>1 and d0<>digest
 union all select 26,'month boundary observed',2,count(distinct utc_day) from ranked where op='pair' and ord=0)
select *,actual is not distinct from expected as ok from results order by t;
