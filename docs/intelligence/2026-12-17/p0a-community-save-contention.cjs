// Hold the private use table briefly. All writes roll back. No HTTP or third-party request.
const assert=require('node:assert/strict'),{spawn}=require('node:child_process'),{once}=require('node:events');
const {createInterface}=require('node:readline'),fs=require('node:fs'),path=require('node:path');
const db='/private/tmp/hommio-p0a-db';
(async()=>{
 const lock=spawn(db,[],{stdio:['pipe','pipe','inherit']});const done=once(lock,'exit');
 const reader=createInterface({input:lock.stdout});const ready=once(reader,'line');
 const release=setTimeout(()=>lock.kill(),7000);
 try{
  lock.stdin.write("begin;set local lock_timeout='1800ms';lock table hi.receipt_use in access exclusive mode;select 'ready';\n");
  assert.equal((await ready)[0],'ready');
  const client=spawn(db,[],{stdio:['pipe','pipe','pipe']});const completed=once(client,'exit');let out='',err='';
  client.stdout.on('data',x=>out+=x);client.stderr.on('data',x=>err+=x);
  client.stdin.end(`begin;
   set local lock_timeout='1200ms';set local statement_timeout='3s';
   create temporary table operation as select gen_random_uuid() id,clock_timestamp() started;
   create temporary table responded as select public.hommio_demo_community_save('DEMO-P0A-SAVED','90170000-0000-4000-8000-000000000031',true,id) body from operation;
   select jsonb_build_object('latencyMs',round(1000*extract(epoch from clock_timestamp()-started)),'saved',body->'saved','changed',body->'changed',
    'legacyRows',(select count(*) from public.hommio_community_save where customer_id=9017 and sn='DEMO-P0A-SAVED' and post_id='90170000-0000-4000-8000-000000000031'),
    'eventRows',(select count(*) from public.hommio_event e where e.id=operation.id),'receipts',(select count(*) from hi.receipt where source_key=operation.id::text),
    'restoredTimeout',current_setting('lock_timeout')) from responded,operation;
   rollback;`);
  assert.equal((await completed)[0],0,err);const evidence=JSON.parse(out.trim());
  assert.ok(evidence.latencyMs<1000);assert.equal(evidence.saved,true);assert.equal(evidence.changed,true);assert.equal(evidence.legacyRows,1);assert.equal(evidence.eventRows,1);
  assert.equal(evidence.receipts,0);assert.equal(evidence.restoredTimeout,'1200ms');assert.ok(err.includes('Community save analysis receipt unavailable'));
  fs.writeFileSync(path.join(__dirname,'p0a-community-save-contention.json'),JSON.stringify({at:new Date().toISOString(),...evidence},null,2)+'\n');
  console.log(evidence);
 }finally{clearTimeout(release);lock.stdin.end('rollback;\n');await done;reader.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1});
