const {readFileSync,readdirSync}=require('node:fs');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {PGlite}=require('@electric-sql/pglite');

test('Shopify import and refresh reconcile real stock per issuing campaign without losing claims',async()=>{
  const db=new PGlite();
  const gid=n=>'gid://shopify/DiscountCodeNode/'+n;
  const uuid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
  const query=async(sql,args=[])=>(await db.query(sql,args)).rows;
  const code=n=>({id:'gid://shopify/DiscountRedeemCode/'+n,code:'GIFT'+n,asyncUsageCount:0});
  const row=n=>({external_id:gid(n),campaign_id:uuid(n),title:'Reward '+n,starts_at:null,ends_at:'2099-12-31',
    status:'active',shopify_display:{codes:['GIFT'+n]},inventory:{limit:20,once:true,used:0,codes:[code(n)]}});
  const save=(rows,importing=false)=>query('select public.hommio_'+(importing?'import':'refresh')+'_shopify_coupons(1,$1::jsonb)',[JSON.stringify(rows)]);
  const stock=()=>query('select code,status,usage_mode,expires_at::date::text as ends from fc_coupon_code where customer_id=1 order by code');
  try{
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create table customer(id bigint primary key);
      insert into customer values(1),(2);
      create table fc_coupon_campaign(campaign_id uuid primary key,customer_id bigint,shopify_discount_node_id text,
        campaign_key text, distribution_mode text,shopify_usage_limit integer,once_per_customer boolean,
        status text,starts_at timestamptz,ends_at timestamptz,updated_at timestamptz);
      create table fc_coupon_code(coupon_code_id uuid primary key default gen_random_uuid(),customer_id bigint,campaign_id uuid,
        code text,shopify_discount_node_id text,shopify_redeem_code_id text,status text,usage_mode text,expires_at timestamptz,
        unique(customer_id,code));
      create table fc_coupon_assignment(coupon_code_id uuid,campaign_id uuid,customer_id bigint);
    `);
    const path='supabase/migrations/';
    const migration=readdirSync(path).find(file=>file.endsWith('_hommio_shopify_coupon_inventory.sql'));
    for(const name of ['20261201200000_hommio_coupon.sql','20261204063000_hommio_shopify_coupon_display.sql',
      '20261218043234_hommio_refresh_shopify_coupons.sql',migration].filter(Boolean)){
      await db.exec(readFileSync(path+name,'utf8'));
    }
    for(let n=1;n<=4;n++)await query("insert into fc_coupon_campaign values ($1,$2,$3,'shopify_123','shared_code',20,true,'active',null,null,null)",
      [uuid(n),n===4?2:1,gid(n)]);
    await save([row(1),row(4)],true);
    assert.deepEqual(await stock(),[{code:'GIFT1',status:'available',usage_mode:'shared',ends:'2099-12-31'}]);
    assert.equal((await query("select enabled from hommio_coupon"))[0].enabled,false);
    const [{id}]=await query('update hommio_coupon set enabled=true,claim_limit=3 returning id');
    await query("insert into hommio_coupon_unlock(coupon_id,condition_key,audience,points) values($1,'points','everyone',100)",[id]);
    await query('delete from fc_coupon_code');
    const update={...row(1),campaign_id:undefined,coupon_id:id,display:{},ends_at:'2100-01-05',
      inventory:{...row(1).inventory,limit:200}};
    await save([update]);await save([update]);
    assert.deepEqual(await stock(),[{code:'GIFT1',status:'available',usage_mode:'shared',ends:'2100-01-05'}]);
    assert.deepEqual(await query('select enabled,claim_limit,points,shopify_usage_limit from hommio_coupon c join hommio_coupon_unlock u on u.coupon_id=c.id join fc_coupon_campaign f using(campaign_id)'),
      [{enabled:true,claim_limit:3,points:100,shopify_usage_limit:200}]);
    await save([{...update,external_id:gid(4),inventory:{...update.inventory,codes:[code(4)]}}]);
    assert.equal((await query('select count(*)::int as n from fc_coupon_code'))[0].n,1);
    await save([{...update,status:'expired',ends_at:'2020-01-01'}]);
    assert.equal((await query('select status from fc_coupon_campaign where campaign_id=$1',[uuid(1)]))[0].status,'paused');
    await save([{...update,ends_at:null}]);
    assert.equal((await stock())[0].ends,null);
    await save([{...update,inventory:{...update.inventory,codes:[code(5)]}}]);
    assert.equal((await stock())[0].status,'disabled');
    await save([{...update,inventory:{...update.inventory,used:200,codes:[code(5)]}}]);
    assert.equal((await stock()).filter(r=>r.status==='available').length,0);
    await save([{...update,inventory:{...update.inventory,limit:300,used:200,codes:[code(5)]}}]);
    assert.equal((await stock())[1].status,'available');
    const unique={...row(2),inventory:{limit:null,once:true,used:1,codes:[code(6),code(7),code(8),{...code(9),asyncUsageCount:1}]}};
    await save([unique],true);
    await query("update fc_coupon_code set status=case code when 'GIFT6' then 'redeemed' when 'GIFT7' then 'assigned' else 'disabled' end where code in ('GIFT6','GIFT7','GIFT8')");
    const second=(await query('select id from hommio_coupon where campaign_id=$1',[uuid(2)]))[0];
    await save([{...unique,coupon_id:second.id,campaign_id:undefined,display:{}}]);
    assert.deepEqual((await stock()).slice(2).map(r=>r.status),['redeemed','assigned','disabled','disabled']);
    await assert.rejects(save([{...row(3),inventory:{...row(3).inventory,codes:[code(5)]}}],true));
    assert.equal((await query('select count(*)::int as n from hommio_coupon'))[0].n,2);
    await save([{...row(3),status:'expired',ends_at:'2020-01-01'}],true);
    assert.equal((await stock()).some(r=>r.code==='GIFT3'),false);
    assert.equal((await query('select count(*)::int as n from fc_coupon_assignment'))[0].n,0);
    assert.equal((await query("select has_function_privilege('authenticated','public.hommio_refresh_shopify_coupons(bigint,jsonb)','execute') as allowed"))[0].allowed,false);
  }finally{await db.close();}
});
