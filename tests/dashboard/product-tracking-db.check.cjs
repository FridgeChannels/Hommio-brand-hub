const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
test('Toki saves a fast recommendation click once, without changing other events',async t=>{
 const db=new PGlite();
 t.after(()=>db.close());
 const sql=readFileSync('supabase/migrations/20261207163000_hommio_earn_actions.sql','utf8');
 const start=sql.indexOf('create or replace function public.hommio_toki_card_action(');
 await db.exec(`
   create table hommio_event(id uuid primary key,customer_id bigint,sn text,channel text,name text,occurred_at timestamptz,properties jsonb);
   create table hommio_product(id uuid,customer_id bigint,channel text,status text,url text);
   create function hommio_card_program_context(text) returns table(customer_id bigint,toki boolean) language sql as 'select 71::bigint,true';
   create function hommio_toki_identity(bigint,text,text) returns jsonb language sql as 'select null::jsonb';
 `+sql.slice(start,sql.indexOf('end $$;',start)+7));
 await db.exec(readFileSync('supabase/migrations/20261223093000_hommio_click_timing.sql','utf8'));
 const click={id:'00000000-0000-4000-8000-000000000001',product_id:'00000000-0000-4000-8000-000000000002',name:'recommendation_click',quick_click:true};
 for(const data of [click,{...click,quick_click:false},{...click,id:click.product_id,name:'open_card'}])
   await db.query("select hommio_toki_card_action('QA',null,null,'events',$1::jsonb)",[JSON.stringify(data)]);
 assert.deepEqual((await db.query('select properties from hommio_event order by id')).rows.map(r=>r.properties.quick_click),[true,undefined]);
});
