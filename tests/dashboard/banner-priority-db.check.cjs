const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
test('priority changes are scoped, versioned and atomic, with separate drafts',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 const id=n=>'88000000-0000-4000-8000-'+String(n).padStart(12,'0');
 await db.exec(`create role anon;create role authenticated;create role service_role;
 create table hommio_campaign(id uuid primary key, customer_id bigint, channel text,status text,priority int,revision int,starts_at timestamptz,ends_at timestamptz,draft_payload jsonb,updated_at timestamptz);
 create function hommio_touch_campaign() returns trigger language plpgsql as $$begin new.revision:=old.revision+1;return new;end$$;
 create trigger touch before update on hommio_campaign for each row execute function hommio_touch_campaign();
 insert into hommio_campaign select ('88000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,1,'dtc','published',3,1,now()-interval '1 day',now()+interval '1 day',null,now() from generate_series(1,10) i;
 update hommio_campaign set status='draft',draft_payload='{"priority":3,"name":"Draft"}' where id='${id(7)}';
 update hommio_campaign set draft_payload='{"priority":3}' where id='${id(8)}';
 update hommio_campaign set status='paused' where id='${id(9)}';
 update hommio_campaign set ends_at=now()-interval '1 hour' where id='${id(10)}';`);
 await db.exec(readFileSync('supabase/migrations/20261223080000_hommio_banner_priorities.sql','utf8'));
 const change=(n,status='Active',revision=1,priority=5)=>({id:id(n),status,revision,priority});
 const save=(list,customer=1,channel='dtc')=>db.query('select hommio_set_banner_priorities($1,$2,$3)',[customer,channel,JSON.stringify(list)]);
 const row=async n=>(await db.query('select * from hommio_campaign where id=$1',[id(n)])).rows[0];
 for(const bad of [change(2,'Active',0),change(7,'Draft',2),change(8,'Active',2),change(10,'Active',2),change(1),change(2,'Active',1,6)]){
   await assert.rejects(save([change(1),bad]));assert.equal((await row(1)).revision,1);
 }
 await assert.rejects(save([change(1)],2));await assert.rejects(save([change(1)],1,'amazon'));
 await save([change(6),change(9,'Paused',2)]);assert.equal((await row(9)).status,'paused');
 const top=async skip=>(await db.query("select id from hommio_campaign where status='published' and ends_at>now() and id<>$1 order by priority desc,id limit 5",[id(skip)])).rows.map(r=>r.id);
 assert.deepEqual(await top(0),[6,1,2,3,4].map(id));assert.deepEqual(await top(6),[1,2,3,4,5].map(id));
 await save([change(7,'Draft',2)]);assert.deepEqual((await row(7)).draft_payload,{priority:5,name:'Draft'});
 await assert.rejects(save([change(6)]));
});
test('Banner draft can retain an unavailable ID while publishing stays strict and imports are marked',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await db.exec(`create role anon; create role authenticated; create role service_role;
 create table hommio_campaign(customer_id bigint,channel text,draft_payload jsonb);
 create table hommio_klaviyo_banner_source(customer_id bigint,channel text,campaign_id uuid);
 insert into hommio_klaviyo_banner_source values (1,'dtc','88000000-0000-4000-8000-000000000001');
 create function hommio_campaign_v11_rows(bigint,text,uuid) returns jsonb language sql as $$select '[{"id":"88000000-0000-4000-8000-000000000001"}]'::jsonb$$;
 create function hommio_validate_batch_scope(bigint,text,jsonb,boolean) returns void language plpgsql as $$begin if $2='wrong' then raise exception 'bad batch';end if; end$$;
 create function hommio_sn_validate_scope(bigint,text,jsonb,boolean) returns void language plpgsql as $$begin raise exception 'missing segment';end$$;
 create function hommio_sn_check_draft_scope() returns trigger language plpgsql as $$begin perform hommio_sn_validate_scope(new.customer_id,new.channel,new.draft_payload,true);return new;end$$;
 create trigger check_draft before insert on hommio_campaign for each row execute function hommio_sn_check_draft_scope();`);
 await db.exec(readFileSync('supabase/migrations/20261223080100_hommio_banner_review.sql','utf8'));
 await db.exec("insert into hommio_campaign values (1,'dtc','{}')");
 await assert.rejects(db.exec("insert into hommio_campaign values (1,'wrong','{}')"),/bad batch/);
 await assert.rejects(db.exec("select hommio_sn_validate_scope(1,'dtc','[]',false)"),/missing segment/);
 for(const customer of [1,2])assert.equal((await db.query("select hommio_campaign_v11_list($1,'dtc') as data",[customer])).rows[0].data[0].sourceRestricted,customer===1);
});

test('legacy priorities fit five levels without moving cards, list rows or draft content',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await db.exec(`create table hommio_campaign(
   id int primary key, customer_id bigint default 1, channel text default 'dtc',
   status text default 'published',priority int not null default 0,ends_at timestamptz default now()+interval '1 day',
   draft_payload jsonb,revision int default 7,updated_at timestamptz default '2026-01-01');
 create function hommio_touch_campaign() returns trigger language plpgsql as $$
 begin new.revision:=old.revision+1;new.updated_at:=now();return new;end$$;
 create trigger hommio_touch_campaign before update on hommio_campaign for each row execute function hommio_touch_campaign();
 create function imported_audience() returns trigger language plpgsql as $$begin return null;end$$;
 create constraint trigger hommio_imported_banner_audience after update on hommio_campaign
   deferrable initially deferred for each row execute function imported_audience();
 insert into hommio_campaign(id,priority) values(8,0),(1,-1),(7,-2),(3,-3),(2,-4),(4,-4);
 insert into hommio_campaign(id,priority,status,draft_payload) values
   (10,3,'draft','{"priority":98,"name":"Keep"}'),(11,99,'ended',null),(12,-5,'draft',null);
 insert into hommio_campaign(id,priority,ends_at) values(13,100000,now()-interval '1 day');
 insert into hommio_campaign(id,channel,priority,draft_payload) values(14,'amazon',0,'{"priority":0,"audienceMode":"conditions"}');
 insert into hommio_campaign(id,customer_id,priority) values(15,2,0),(16,3,4);`);
 const live=async()=> (await db.query("select id from hommio_campaign where customer_id=1 and channel='dtc' and ends_at>now() and status='published' order by priority desc,id")).rows;
 const before=await live();
 const {readdirSync}=require('node:fs');
 const file=readdirSync('supabase/migrations').find(n=>n.endsWith('_hommio_normalize_banner_priorities.sql'));
 if(file)await db.exec(readFileSync('supabase/migrations/'+file,'utf8'));
 const rows=await db.query("select id,priority,draft_payload,revision,updated_at='2026-01-01' as unchanged from hommio_campaign");
 const byId=Object.fromEntries(rows.rows.map(r=>[r.id,r]));
 assert.deepEqual(before.map(r=>byId[r.id].priority),[5,4,3,2,1,1]);
 assert.deepEqual(await live(),before);
 assert.ok(rows.rows.every(r=>r.unchanged && r.priority>=1 && r.priority<=5));
 assert.deepEqual(byId[10].draft_payload,{priority:5,name:'Keep'});
 assert.deepEqual(byId[14].draft_payload,{priority:3,audienceMode:'conditions'});
 assert.equal(byId[14].priority,3);assert.equal(byId[15].priority,3);
 assert.equal(byId[16].priority,4);assert.equal(byId[16].revision,7);
 assert.equal(byId[10].revision,8);assert.equal(byId[14].revision,8);
 assert.equal((await db.query("insert into hommio_campaign(id) values (17) returning priority")).rows[0].priority,3);
 await assert.rejects(db.exec("update hommio_campaign set priority=-1 where id=8"),/check constraint/);
 await assert.rejects(db.exec("update hommio_campaign set draft_payload='{\"priority\":98}' where id=10"),/check constraint/);
 assert.equal((await db.query("update hommio_campaign set priority=4 where id=8 returning revision")).rows[0].revision,9);
 const blocked=new PGlite();t.after(()=>blocked.close());
 await blocked.exec(`create table hommio_campaign(id int primary key,customer_id int,channel text,status text,priority int,ends_at timestamptz,draft_payload jsonb,revision int);
 create function hommio_touch_campaign() returns trigger language plpgsql as $$begin return new;end$$;
 create trigger hommio_touch_campaign before update on hommio_campaign for each row execute function hommio_touch_campaign();
 insert into hommio_campaign select i,1,'dtc','published',-i,now()+interval '1 day',null,0 from generate_series(1,6) i;`);
 await assert.rejects(blocked.exec(readFileSync('supabase/migrations/'+file,'utf8')),/preserve/);
 assert.equal((await blocked.query('select max(priority) as p from hommio_campaign')).rows[0].p,-1);
});
