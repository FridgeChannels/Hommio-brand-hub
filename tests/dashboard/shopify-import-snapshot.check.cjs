const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {PGlite} = require('@electric-sql/pglite');

const load = name=>readFileSync('supabase/migrations/'+name,'utf8');
const id = n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const gid = n=>'gid://shopify/DiscountCodeNode/'+n;

test('Shopify candidate snapshot keeps saved displays, bounded legacy previews, tenant and provider state', async()=>{
  const db=new PGlite();
  try{
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create table customer(id bigint primary key);
      create table fc_user_identity(fc_user_id text primary key);
      create table magnet(id bigint primary key);
      insert into customer values(1),(2),(3),(4);
      create table hommio_integration(customer_id bigint,provider text,status text,secret_ref text,primary key(customer_id,provider));`);
    for(const name of ['20260610000000_fc_coupon_schema.sql','20260622154000_shared_coupon_codes.sql',
      '20260622190000_coupon_discount_target.sql','20260622230000_coupon_combines_with_restrictions_fix.sql',
      '20260622240000_coupon_min_purchase_quantity.sql','20260622250000_free_shipping_destination_rules.sql',
      '20261201200000_hommio_coupon.sql','20261204063000_hommio_shopify_coupon_display.sql',
      '20261222080539_hommio_shopify_import_snapshot.sql'])await db.exec(load(name));
    const snapshot=async customer=>(await db.query('select public.hommio_shopify_import_snapshot($1) as result',[customer])).rows[0].result;
    const issuer=async(n,customer,external)=>db.query(`insert into fc_coupon_campaign
      (campaign_id,customer_id,name,campaign_key,discount_type,shopify_discount_node_id,status,created_at)
      values($1,$2,$3,$3,'percentage',$4,'active','2026-12-18')`,[id(n),customer,'Campaign '+n,external]);
    const coupon=async(n,customer,campaign,external,status)=>db.query(`insert into hommio_coupon
      (id,customer_id,channel,source,external_id,title,campaign_id,status) values($1,$2,'dtc','shopify',$3,'Offer',$4,$5)`,
      [id(n),customer,external,id(campaign),status]);
    const code=async(n,customer,campaign,value,synced=true)=>db.query(`insert into fc_coupon_code
      (coupon_code_id,customer_id,campaign_id,code,shopify_redeem_code_id) values($1,$2,$3,$4,$5)`,
      [id(n),customer,id(campaign),value,synced?String(n):null]);
    await db.exec(`insert into customer_shopify_config(customer_id,shop_domain,access_token_ref) values
      (1,'one.myshopify.com','credential-ref'),(2,'two.myshopify.com','credential-ref'),(3,'three.myshopify.com','credential-ref');
      insert into hommio_integration values(2,'toki','ready','toki-credential-ref');`);
    for(const [n,brand,external] of [[1,1,gid(1)],[2,1,gid(2)],[3,1,gid(3)],[4,1,null],[5,2,gid(1)],[6,1,gid(6)]])await issuer(n,brand,external);
    await coupon(101,1,1,gid(1),'expired');
    await coupon(102,1,1,'old-link','paused'); // Exact external ID takes precedence.
    await coupon(103,1,2,'legacy-link','scheduled');
    await coupon(104,1,2,'legacy-link-z','expired'); // Legacy lookup matches the previous ordered map.
    await coupon(105,2,5,gid(1),'active');
    await db.query('insert into hommio_shopify_coupon_display values($1,1,$2::jsonb)',[id(101),JSON.stringify({codes:['SAVED'],type:'Amount off order'})]);
    await code(201,1,1,'SHOULD-NOT-BE-READ');
    for(let n=202;n<=206;n++)await code(n,1,2,'LEGACY-'+n);
    await code(200,1,2,'LOCAL',false);
    await code(207,2,2,'CROSS-BRAND'); // A legacy row with inconsistent campaign ownership is not exposed.
    await code(208,1,3,'UNIMPORTED');
    await code(209,1,4,'LOCAL-CAMPAIGN');
    await db.query(`insert into fc_coupon_code(customer_id,campaign_id,code,shopify_redeem_code_id)
      select 1,$1,'bulk-'||n,'bulk-'||n from generate_series(1,20000) n`,[id(2)]);
    await db.query(`insert into fc_coupon_code(customer_id,campaign_id,code,shopify_redeem_code_id)
      select 2,$1,'other-'||n,'other-'||n from generate_series(1,80000) n`,[id(5)]);
    await db.exec('analyze public.fc_coupon_code');
    const plan=await db.query(`explain (analyze, buffers, timing off)
      select coupon_code_id,code from fc_coupon_code
      where customer_id=1 and campaign_id=$1 and shopify_redeem_code_id is not null
      order by coupon_code_id limit 3`,[id(2)]);
    const planText=plan.rows.map(row=>row['QUERY PLAN']).join('\n');
    assert.match(planText,/idx_fc_coupon_code_shopify_preview/);
    assert.match(planText,/actual rows=3/);
    console.log(planText.split('\n').filter(line=>/Limit|Index Scan|Execution Time/.test(line)).join('\n'));
    const result=await snapshot(1);
    assert.equal(result.tokiBound,false);
    assert.equal(result.shopifyBound,true);
    assert.deepEqual(result.rows.map(row=>row.campaign.campaign_id),[id(1),id(2),id(3),id(6)]);
    assert.equal(result.rows[0].coupon.status,'expired');
    assert.deepEqual(result.rows[0].display.codes,['SAVED']);
    assert.deepEqual(result.rows[0].campaign.synced_codes,[]);
    assert.equal(result.rows[1].coupon.status,'expired');
    assert.deepEqual(result.rows[1].campaign.synced_codes.map(row=>row.code),['LEGACY-202','LEGACY-203','LEGACY-204']);
    assert.equal(result.rows[2].coupon,null);
    assert.deepEqual(result.rows[2].campaign.synced_codes,[{code:'UNIMPORTED'}]);
    assert.deepEqual(result.rows[3].campaign.synced_codes,[]);
    assert.deepEqual(await snapshot(2),{shopifyBound:true,tokiBound:true,rows:[]});
    assert.deepEqual(await snapshot(3),{shopifyBound:true,tokiBound:false,rows:[]});
    assert.deepEqual(await snapshot(4),{shopifyBound:false,tokiBound:false,rows:[]});
    assert.equal(JSON.stringify(result).includes('credential-ref'),false);
    const permissions=await db.query(`select has_function_privilege('anon','public.hommio_shopify_import_snapshot(bigint)','execute') anon,
      has_function_privilege('authenticated','public.hommio_shopify_import_snapshot(bigint)','execute') authenticated,
      has_function_privilege('service_role','public.hommio_shopify_import_snapshot(bigint)','execute') service`);
    assert.deepEqual(permissions.rows[0],{anon:false,authenticated:false,service:true});
    await db.exec(`insert into fc_coupon_campaign(customer_id,name,campaign_key,discount_type,shopify_discount_node_id)
      select 3,'History '||n,'history-'||n,'percentage','gid://shopify/DiscountCodeNode/'||n from generate_series(1,1001) n`);
    assert.equal((await snapshot(3)).rows.length,1001);
  }finally{await db.close();}
});
