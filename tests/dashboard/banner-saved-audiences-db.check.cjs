const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { PGlite } = require('@electric-sql/pglite');

function readFunction(migration, name) {
  const sql = readFileSync('supabase/migrations/' + migration, 'utf8');
  const declaration = sql.indexOf('function public.' + name + '(');
  const start = sql.lastIndexOf('create ', declaration);
  return sql.slice(start, sql.indexOf('$$;', declaration) + 3);
}

test('Banner templates preserve scoped rules and history across draft edits', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create table hommio_saved_audience(id uuid primary key, customer_id bigint, channel text, name text,
      rules jsonb, updated_at timestamptz default now());
    create table hommio_campaign(id uuid primary key, customer_id bigint, channel text, name text,
      draft_payload jsonb, sn_groups jsonb, updated_at timestamptz default now());
    create table hommio_box(id uuid primary key, customer_id bigint, order_id bigint);
    create table hommio_order_channel(customer_id bigint, order_id bigint, channel text);
    create table hommio_sn_dimension(key text, multiple boolean, choices text[]);
    insert into hommio_order_channel values (1,10,'dtc');
    insert into hommio_box values ('00000000-0000-4000-8000-000000000010',1,10);
    insert into hommio_sn_dimension values ('flavor_preference',true,array['Blueberry','Lemon']);`);
  await db.exec(readFunction('20261204103352_hommio_audience_batch_scope.sql','hommio_sn_validate_scope'));
  await db.exec(readFunction('20261205074243_hommio_personal_audience.sql','hommio_sn_validate_groups'));
  await db.exec(readFileSync('supabase/migrations/20261214000200_hommio_banner_saved_audiences.sql','utf8'));
  await db.exec(readFileSync('docs/intelligence/2026-12-17/p0b-saved-read.sql','utf8'));
  const templateId='00000000-0000-4000-8000-000000000011';
  const batchId='00000000-0000-4000-8000-000000000010';
  const groupId='00000000-0000-4000-8000-000000000012';
  const bannerId='00000000-0000-4000-8000-000000000013';
  const rule=value=>({filter:'flavor_preference',operator:'any',values:[value]});
  const rules={cardScope:'batches',batchIds:[batchId],filters:[[rule('Blueberry')]],exclusions:[[rule('Lemon')]]};
  const published={id:groupId,name:'Published audience',type:'custom',...rules,experience:{productId:'original product'}};
  const incomplete={...published,name:'Unfinished edits',filters:[[{filter:'',operator:'',values:[]}]]};
  await db.query(`insert into hommio_campaign(id,customer_id,channel,name,draft_payload,sn_groups)
    values ($1,1,'dtc','Previous Banner',$2::jsonb,$3::jsonb)`,[bannerId,
    JSON.stringify({audienceVersion:'sn-v1',audienceGroups:[incomplete]}),JSON.stringify([published])]);
  await db.query(`insert into hommio_saved_audience(id,customer_id,channel,name,rules) values
    (gen_random_uuid(),1,'dtc','Legacy audience','{}'),(gen_random_uuid(),2,'dtc','Another brand','{}')`);

  const write=async (entry,channel='dtc')=>(await db.query(
    'select hommio_banner_save_audience(1,$1,$2::jsonb) as saved',[channel,JSON.stringify(entry)],
  )).rows[0].saved;
  const input={id:templateId,name:'Reusable audience',...rules,experience:{productId:'unrelated'}};
  assert.deepEqual((await write(input)).rules,rules);
  assert.equal((await write(input)).id,templateId);
  await assert.rejects(write({...input,name:'Conflicting retry'}),{code:'55000'});
  await assert.rejects(write(input,'amazon'),/batches from the current channel/i);
  await assert.rejects(write({...input,filters:[[{filter:'unknown',operator:'any',values:['Blueberry']}]]}),{code:'22023'});

  const list=async (customer=1,channel='dtc')=>(await db.query(
    'select hommio_banner_saved_audiences($1,$2) as choices',[customer,channel],
  )).rows[0].choices;
  const choices=await list();
  assert.equal(choices.filter(row=>row.name==='Reusable audience').length,1);
  const historical=choices.find(row=>row.source==='banner');
  assert.equal(historical.name,'Published audience');
  assert.equal(historical.bannerName,'Previous Banner');
  assert.deepEqual(historical.rules,rules);
  assert.deepEqual((await list(2)).map(row=>row.name),['Another brand']);
  for (const broken of [{filters:[[]]}, {filters:[[{filter:'flavor_preference',values:['Lemon']}]]},
    {exclusions:[[rule(' ')]]}, {batchIds:['not-a-batch']}, {filters:[1]}]) {
    await db.query('update hommio_campaign set draft_payload=$1::jsonb where id=$2',[
      JSON.stringify({audienceVersion:'sn-v1',audienceGroups:[{...published,name:'Incomplete',...broken}]}),bannerId]);
    assert.equal((await list()).find(row=>row.source==='banner')?.name,'Published audience');
  }
  assert.deepEqual(await list(1,'amazon'),[]);
  assert.deepEqual((await db.query("select hommio_audience_templates(1,'dtc') as legacy")).rows[0].legacy.map(row=>row.name),['Legacy audience']);
});
