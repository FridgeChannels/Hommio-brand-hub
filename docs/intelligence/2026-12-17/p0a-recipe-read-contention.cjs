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
   create temporary table responded as select public.hommio_demo_recipe_observe('DEMO-P0A-RECIPE','90170000-0000-4000-8000-000000000021',id,null) body from operation;
   select jsonb_build_object('latencyMs',round(1000*extract(epoch from clock_timestamp()-started)),'observation',body,
    'recipeAvailable',exists(select from jsonb_array_elements(public.hommio_recipe_library(9017,'dtc',false)) x where x->>'id'='90170000-0000-4000-8000-000000000021'),
    'eventRows',(select count(*) from public.hommio_event e where e.properties->>'view_id'=operation.id::text),'receipts',(select count(*) from hi.receipt where source_key=operation.id::text),
    'restoredTimeout',current_setting('lock_timeout')) from responded,operation;
   rollback;`);
  assert.equal((await completed)[0],0,err);const evidence=JSON.parse(out.trim());
  assert.ok(evidence.latencyMs<1000);assert.equal(evidence.observation,null);assert.equal(evidence.recipeAvailable,true);
  assert.equal(evidence.eventRows,0);assert.equal(evidence.receipts,0);assert.equal(evidence.restoredTimeout,'1200ms');
  fs.writeFileSync(path.join(__dirname,'p0a-recipe-read-contention.json'),JSON.stringify({at:new Date().toISOString(),...evidence},null,2)+'\n');
  console.log(evidence);
 }finally{clearTimeout(release);lock.stdin.end('rollback;\n');await done;reader.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1});
