const {PGlite}=require('@electric-sql/pglite');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
 const db=new PGlite();try {
  const sql=fs.readFileSync(path.join(__dirname,'p0a-survey-declaration-read-model.sql'),'utf8');
  const match=sql.match(/, grouped as \(([\s\S]*?)\n \), result as/);
  assert.ok(match,'brand reader does not group reviewed choices by submitted answer');
  await db.exec(`create table available(response_id int,definition_id int,kind text,choices text[],scale integer,
   description text,value jsonb,option_key text,observed_at timestamp,available_at timestamp,id int);
   insert into available values (1,2,'multiple_choice',array['Vanilla','Cocoa'],null,'Reported flavors','"cocoa"','Cocoa',now(),now(),2),
   (2,3,'rating',array['4'],5,'Selection rating','4','4',now(),now(),3);`);
  async function read(){return (await db.query(match[1]+' order by response_id')).rows;}
  let [multi,rate]=await read();assert.deepEqual(multi.value,['cocoa']);assert.equal(multi.complete,false);
  assert.equal(rate.value,4);assert.equal(rate.scale,5);
  await db.exec(`insert into available select response_id,definition_id,kind,choices,scale,description,'"vanilla"'::jsonb,'Vanilla',observed_at,available_at,1 from available where id=2`);
  [multi]=await read();assert.deepEqual(multi.value,['vanilla','cocoa']);assert.equal(multi.complete,true);
  console.log('Partial selections, complete ordered selections, and numeric rating scale passed in offline PostgreSQL.');
 }finally{await db.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1});
