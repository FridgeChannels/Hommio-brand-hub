// Execute the same normalization used by the SQL publisher, in an offline PostgreSQL engine.
const {PGlite}=require('@electric-sql/pglite');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
(async()=>{
 const db=new PGlite();try{
  await db.exec('create schema hi');
  const sql=fs.readFileSync(path.join(__dirname,'p0a-survey-declaration.sql'),'utf8');
  const ddl=sql.match(/create or replace function hi\.survey_mapped_value\([\s\S]*?\$\$;/);
  assert.ok(ddl,'publisher has no typed survey value contract');
  await db.exec(ddl[0]);
  const cases=[
   ['rating','4','4','integer',{ratingScale:5},{questionType:'rating',ratingScale:5},4],
   ['rating','4','5','integer',{ratingScale:5},{questionType:'rating',ratingScale:5},null],
   ['rating','4','4','text',{ratingScale:5},{questionType:'rating',ratingScale:5},null],
   ['rating','4','4','integer',{ratingScale:10},{questionType:'rating',ratingScale:5},null],
   ['rating','6','6','integer',{ratingScale:5},{questionType:'rating',ratingScale:5},null],
   ['rating','0','0','integer',{ratingScale:5},{questionType:'rating',ratingScale:5},null],
   ['rating','4','4','integer',{ratingScale:5},{questionType:'rating',ratingScale:'5'},null],
   ['rating','ten','ten','integer',{ratingScale:10},{questionType:'rating',ratingScale:10},null],
   ['rating','10','10','integer',{ratingScale:10},{questionType:'rating',ratingScale:10},10],
   ['single_choice','Vanilla','vanilla','text',{},{options:['Vanilla']},'vanilla'],
   ['multiple_choice','Cocoa','cocoa','text',{},{questionType:'multiple_choice',options:['Vanilla','Cocoa']},'cocoa'],
   ['multiple_choice','Mint','mint','text',{},{questionType:'multiple_choice',options:['Vanilla','Cocoa']},null],
   ['multiple_choice','Cocoa','cocoa','text',{},{questionType:'single_choice',options:['Cocoa']},null],
   ['text_input','4','4','integer',{ratingScale:5},{questionType:'text_input'},null]
  ];
  for(const [kind,choice,code,type,spec,q,expected] of cases){
   const res=await db.query('select hi.survey_mapped_value($1,$2,$3,$4,$5::jsonb,$6::jsonb) as v',[kind,choice,code,type,JSON.stringify(spec),JSON.stringify(q)]);
   assert.deepEqual(res.rows[0].v,expected,JSON.stringify({kind,choice,code,type,spec,q}));
  }
  console.log(cases.length+' offline PostgreSQL typed mapping checks passed');
 }finally{await db.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1});
