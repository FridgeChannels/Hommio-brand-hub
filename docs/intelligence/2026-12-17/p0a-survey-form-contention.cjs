// Hold only the isolated archive table. Consumer actions in the second session roll back.
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {createInterface} = require('node:readline');
const assert = require('node:assert/strict');
const db='/private/tmp/hommio-p0a-db';
(async()=>{
 const locker=spawn(db,[],{stdio:['pipe','pipe','inherit']});
 const lines=createInterface({input:locker.stdout});
 const done=once(locker,'exit');
 try{
  const ready=once(lines,'line');
  locker.stdin.write("begin; lock table hi.survey_submission_form in access exclusive mode; select 'ready';\n");
  assert.equal((await ready)[0],'ready');
  const other=spawn(db,[],{stdio:['pipe','pipe','inherit']});
  const result=once(other,'exit');let out='';
  other.stdout.on('data',chunk=>out+=chunk);
  other.stdin.end(`begin;
   set local lock_timeout='1200ms';
   set local statement_timeout='4s';
   do $$declare sn constant text:='DEMO-P0A-OPEN'; sid constant uuid:='90170000-0000-4000-8000-000000000041';
   f jsonb; a jsonb; r jsonb; op uuid:=gen_random_uuid(); n int; started timestamptz;
   begin
   select v into strict f from jsonb_array_elements(public.hommio_demo_earn_page_versioned(sn)->'surveys') v where v->>'id'=sid::text;
   a:=jsonb_build_array(jsonb_build_object('questionId',f->'questions'->0->>'id','option',f->'questions'->0->'options'->>0));
   started:=clock_timestamp();r:=public.hommio_demo_submit_earn_versioned(sn,sid,op,a,f->>'formVersion');
   if clock_timestamp()-started>interval '1 second' or r->>'state' is distinct from 'completed' then raise exception 'capture delayed or failed submission';end if;
   if public.hommio_demo_submit_earn_versioned(sn,sid,op,a,f->>'formVersion') is distinct from r then raise exception 'retry changed award';end if;
   select count(*) into n from public.hommio_event e join public.hommio_survey_response ans on ans.submission_id=(e.properties->>'submission_id')::uuid and ans.survey_id=sid and ans.sn=e.sn
    where e.customer_id=9017 and e.sn='DEMO-P0A-OPEN' and e.properties->>'operation_id'=op::text;
   if n<>1 or current_setting('lock_timeout')<>'1200ms' then raise exception 'source, retry or caller timeout mismatch';end if;
   end $$;
   select 'complete';rollback;`);
  assert.equal((await result)[0],0);assert.equal(out.trim(),'complete');
  console.log('Completed and retried in the original transaction during archive lock; one response, original timeout retained.');
 }finally{locker.stdin.end('rollback;\n');await done;lines.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1});
