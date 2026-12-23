const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync, readdirSync } = require("node:fs");
const { join } = require("node:path");
const { PGlite } = require(process.env.AUDIENCE_PGLITE_MODULE || "@electric-sql/pglite");

const migrations = join(__dirname, "../../supabase/migrations");
function read(suffix) {
  const filename = readdirSync(migrations).find(name => name.endsWith(suffix));
  assert.ok(filename, "Migration missing: " + suffix);
  return readFileSync(join(migrations, filename), "utf8");
}

test("scoped Codex RPCs protect tables, leases, and selected-platform publishing", async () => {
  const db = new PGlite();
  const row = async (sql, params) => (await db.query(sql, params)).rows[0];
  const token = "a".repeat(64);
  const claim = (secret, target = null) => row("select hommio_worker_claim_community_discovery($1,$2) value", [secret, target]);
  const finish = (job, posts, failed = false) => row("select hommio_worker_finish_community_discovery($1,$2,$3,$4,$5) value", [
    token, job.id, job.lease, JSON.stringify(posts), failed,
  ]);
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role;
      create table public.hommio_community_setting (
        customer_id bigint, channel text, enabled boolean, primary key (customer_id, channel)
      );
      create table public.hommio_product (
        id uuid, customer_id bigint, channel text, tags text[], title text, url text, image_url text, price text, status text, shopify_sku text
      );
      create table public.hommio_community_post (
        id uuid default gen_random_uuid(), customer_id bigint, channel text, origin text, kind text,
        source text, source_url text, title text, body text, author text, image_url text, posted_at timestamptz,
        published_at timestamptz, rating smallint, topics text[] default '{}', product_id uuid,
        constraint hommio_community_post_source_check check (source in ('instagram', 'x', 'product_review', 'amazon_review'))
      );
      create unique index fixture_post_source_url on public.hommio_community_post(customer_id,channel,source_url)
        where source_url is not null;
      insert into public.hommio_community_setting values (824,'dtc',true),(825,'dtc',true);
    `);
    await db.exec(read("_hommio_community_discovery.sql"));
    const rules = JSON.stringify({ platforms: ["YouTube"], keywords: ["Mosh"], accounts: [], hashtags: [] });
    await row("select hommio_save_community_discovery(825,0,$1,true,1)", [rules]);
    await row("select hommio_save_community_discovery(824,0,$1,true,1)", [rules]);
    const { id } = await row("select id from hommio_community_discovery_run where customer_id=824");
    await db.exec(read("_hommio_community_discovery_worker_rpc.sql"));
    await db.exec(read("_hommio_dtc_community_publication_visibility.sql"));
    await row("insert into hommio_discovery_worker_private.credential (name, token_digest) values ('test', sha256(convert_to($1,'UTF8')))", [token]);

    await db.exec("set role anon");
    await assert.rejects(claim("invalid"), { code: "42501" });
    await assert.rejects(row("select * from hommio_community_discovery_run"), { code: "42501" });
    await assert.rejects(row("select * from hommio_discovery_worker_private.credential"), { code: "42501" });
    await assert.rejects(row("select hommio_claim_community_discovery()"), { code: "42501" });

    const { value: job } = await claim(token, id);
    assert.equal(job.customerId, 824);
    assert.deepEqual(job.criteria.platforms, ["YouTube"]);
    assert.equal((await claim(token, id)).value, null);

    const post = {
      platform: "YouTube", source: "youtube", source_url: "https://www.youtube.com/watch?v=ABCDEFGHIJK",
      title: "Mosh test", body: "Testing a Mosh snack", author: "@creator",
      posted_at: "2026-11-09T20:13:00.000Z", topics: [],
    };
    assert.deepEqual((await finish({ ...job, lease: "00000000-0000-4000-8000-000000000001" }, [])).value, { error: "lease" });
    await assert.rejects(finish(job, [{ ...post, source_url: "https://www.youtube.com.example.invalid/watch?v=ABCDEFGHIJK" }]), { code: "22023" });
    const wrongPlatform = { ...post, platform: "Reddit", source: "reddit", source_url: "https://www.reddit.com/r/protein/comments/abcd/" };
    assert.deepEqual((await finish(job, [post, post, wrongPlatform])).value, { status: "completed", insertedCount: 1 });
    assert.deepEqual((await finish(job, [post])).value, { error: "lease" });

    await db.exec("reset role");
    assert.deepEqual(await row("select customer_id,source from hommio_visible_community_post"), { customer_id: 824, source: "youtube" });
    assert.deepEqual(await row("select status from hommio_community_discovery_run where customer_id=825"), { status: "queued" });

    const productId = "00000000-0000-4000-8000-000000000825";
    await row("insert into hommio_product (id,customer_id,channel,title) values ($1,824,'dtc','QA snack')", [productId]);
    for (const [source, runId] of [["instagram", id], ["x", id], ["instagram", null]]) {
      const { id: postId } = await row(`insert into hommio_community_post
        (customer_id,channel,kind,body,source,discovery_run_id,product_id,published_at)
        values (824,'dtc','post','QA snack', $1,$2,$3,case when $2::uuid is not null then now() end) returning id`,
      [source, runId, productId]);
      assert.deepEqual(await row("select product_id from hommio_visible_community_post where id=$1", [postId]), { product_id: productId });
      if (runId) {
        await row("update hommio_community_post set published_at=null where id=$1", [postId]);
        assert.equal(await row("select id from hommio_visible_community_post where id=$1", [postId]), undefined,
          "unpublished Discovery result must be excluded even with a catalog product");
      }
    }

    await db.exec("set role authenticated");
    await assert.rejects(claim(token), { code: "42501" });
    await db.exec("reset role");
    await db.exec(read("_hommio_community_daily_discovery.sql"));
    await db.exec(read("_hommio_community_product_matching.sql"));
    await db.exec(read("_hommio_community_youtube_thumbnails.sql"));
    const expectedProduct = "00000000-0000-4000-8000-000000000101";
    const otherBrandProduct = "00000000-0000-4000-8000-000000000102";
    await db.query(`insert into public.hommio_product (id,customer_id,channel,title,status) values
      ($1,824,'dtc','Chocolate Sea Salt','active'),($2,828,'dtc','Chocolate Sea Salt','active'),
      (gen_random_uuid(),828,'dtc','Peanut Butter Cup','active'),(gen_random_uuid(),828,'dtc','Archived Bar','archived'),
      (gen_random_uuid(),828,'dtc','Draft Bar','draft'),(gen_random_uuid(),828,'amazon','Amazon Bar','active'),
      (gen_random_uuid(),825,'dtc','Foreign Bar','active')`, [expectedProduct, otherBrandProduct]);
    const boundUrl = "https://www.youtube.com/watch?v=ABCDEFGHIJ8";
    const savedCover = "https://cdn.example.com/my-cover.webp";
    await db.query(`insert into public.hommio_community_post
      (customer_id, channel, kind, source, source_url, body, author, discovery_run_id, product_id, published_at, image_url)
      values (824,'dtc','post','youtube',$1,'Mosh QA snack','@creator',$2,$3,now(),$4)`, [boundUrl,id,productId,savedCover]);
    const rulesForDay = (after = 0, customer = null) => row("select hommio_worker_daily_community_settings($1,$2) value", [after, customer]);
    const daily = (customer, revision, posts, failed = false) => row(
      "select hommio_worker_finish_daily_community($1,$2,$3,$4) value",
      [customer, revision, JSON.stringify(posts), failed],
    );
    await db.exec(`insert into hommio_community_setting (customer_id,channel,enabled) values
      (824,'amazon',true),(826,'dtc',false),(827,'dtc',true),(828,'dtc',true)`);
    await row("select hommio_save_community_discovery(828,0,$1,false,1)", [rules]);
    assert.deepEqual((await row("select hommio_save_community_discovery(828,1,$1,true,1) value", [rules])).value,
      {error:"settings_only"});
    assert.equal((await row("select count(*)::int n from hommio_community_discovery_run where customer_id=828")).n, 0);
    await db.exec("set role anon");
    await assert.rejects(rulesForDay(), {code:"42501"});
    await assert.rejects(daily(824,1,[]), {code:"42501"});
    assert.equal((await claim(token)).value, null);
    await db.exec("reset role; set role service_role");
    assert.deepEqual((await rulesForDay()).value.map(setting => setting.customerId), [824,825,828]);
    assert.deepEqual((await rulesForDay(825)).value.map(setting => setting.customerId), [828]);
    assert.deepEqual((await rulesForDay(0,824)).value.map(setting => setting.customerId), [824]);
    assert.equal((await daily(824,0,[post])).value.error, "revision");
    assert.equal((await daily(826,0,[post])).value.error, "authorization");
    assert.equal((await daily(827,0,[post])).value.error, "criteria");
    assert.deepEqual((await daily(825,1,[],true)).value, {status:"failed"});
    assert.deepEqual((await daily(825,1,[])).value, {status:"completed",insertedCount:0});
    const withAuthor = {...post,body:"A Mosh Chocolate Sea-Salt review.",author_display_name:"Real Creator",author_avatar_url:"https://yt3.ggpht.com/creator-avatar"};
    await assert.rejects(daily(824,1,[{...withAuthor,author_avatar_url:"https://yt3.ggpht.com.example.invalid/avatar"}]),{code:"22023"});
    assert.deepEqual((await daily(824,1,[withAuthor,withAuthor,wrongPlatform,{...withAuthor,source_url:boundUrl}])).value,{status:"completed",insertedCount:0});
    assert.deepEqual((await daily(824,1,[withAuthor])).value,{status:"already_completed"});
    const otherTitles = ["Chocolate Sea Salty", "Chocolate Sea Salt and Peanut Butter Cup", "Archived Bar", "Draft Bar", "Amazon Bar", "Foreign Bar"];
    const otherPosts = otherTitles.map((title, index) => ({...withAuthor, source_url:`https://www.youtube.com/watch?v=ABCDEFGHIJ${index}`, title, body:"A Mosh review."}));
    assert.deepEqual((await daily(828,1,[withAuthor,withAuthor,wrongPlatform,...otherPosts,{...withAuthor,source_url:"https://www.youtube.com/watch?v=ABCDEFGHIJ9",body:"Different",title:"Different"}])).value,{status:"completed",insertedCount:7});
    assert.deepEqual((await rulesForDay()).value, []);
    await db.exec("reset role");
    assert.deepEqual((await db.query(`select customer_id,author,author_display_name,author_avatar_url,product_id
      from hommio_visible_community_post where source_url=$1 order by customer_id`, [post.source_url])).rows,
    [[824,expectedProduct],[828,otherBrandProduct]].map(([customer_id,product_id])=>({customer_id,author:"@creator",author_display_name:"Real Creator",author_avatar_url:"https://yt3.ggpht.com/creator-avatar",product_id})));
    assert.deepEqual((await db.query(`select product_id from hommio_visible_community_post
      where customer_id=828 and source_url <> $1`, [post.source_url])).rows, otherTitles.map(() => ({product_id:null})));
    assert.deepEqual(await row(`select product_id from hommio_visible_community_post where source_url=$1`, [boundUrl]), {product_id:productId});
    const youtubeCovers = await db.query(`select customer_id,image_url from hommio_visible_community_post
      where source_url=$1 order by customer_id`, [post.source_url]);
    assert.deepEqual(youtubeCovers.rows, [824,828].map(customer_id => ({customer_id, image_url:"https://i.ytimg.com/vi/ABCDEFGHIJK/mqdefault.jpg"})));
    assert.deepEqual(await row(`select image_url from hommio_visible_community_post where source_url=$1`, [boundUrl]), {image_url:savedCover});
    assert.deepEqual(await row(`select distinct image_url from hommio_visible_community_post where source='instagram'`), {image_url:null});
    const { id: noncanonicalPost } = await row(`insert into public.hommio_community_post
      (customer_id, channel, kind, source, source_url, body, discovery_run_id, published_at)
      values (824,'dtc','post','youtube','https://www.youtube.com.example.invalid/watch?v=ABCDEFGHIJK','Mosh test',$1,now()) returning id`, [id]);
    assert.deepEqual(await row(`select image_url from hommio_visible_community_post where id=$1`, [noncanonicalPost]), {image_url:null});
    await db.exec("set role authenticated");
    await assert.rejects(rulesForDay(), {code:"42501"});
    await assert.rejects(daily(824,1,[]), {code:"42501"});
    await db.exec("reset role");
    await db.exec(read("_hommio_community_daily_status.sql"));
    const begin = (customer, revision) => row("select hommio_worker_begin_daily_community($1,$2) value", [customer,revision]);
    const complete = (run, posts, failed = false) => row("select hommio_worker_complete_daily_community($1,$2,$3,$4) value", [
      run.runId, run.lease, JSON.stringify(posts), failed,
    ]);
    const status = customer => row("select hommio_community_daily_status($1) value", [customer]);
    await row("insert into hommio_community_setting (customer_id,channel,enabled) values (829,'dtc',true),(830,'dtc',true)");
    await row("select hommio_save_community_discovery(829,0,$1,false,1)", [rules]);
    await row("select hommio_save_community_discovery(830,0,$1,false,1)", [rules]);
    await db.exec("set role authenticated");
    await assert.rejects(begin(829,1), {code:"42501"});
    await assert.rejects(status(829), {code:"42501"});
    await db.exec("reset role; set role service_role");
    assert.equal((await status(829)).value, null);
    assert.deepEqual((await begin(826,0)).value, {error:"authorization"});
    const { value: running } = await begin(829,1);
    assert.equal(running.status, "running");
    assert.deepEqual((await begin(829,1)).value, {status:"already_running"});
    const runningStatus = (await status(829)).value;
    assert.equal(runningStatus.status, "running");
    assert.ok(Date.parse(runningStatus.startedAt));
    assert.equal(Object.hasOwn(runningStatus, "lease"), false);
    assert.equal((await status(830)).value, null);
    assert.deepEqual((await complete(running, [], true)).value, {status:"failed"});
    assert.equal((await status(829)).value.status, "failed");
    const { value: retry } = await begin(829,1);
    assert.notEqual(running.lease, retry.lease);
    assert.deepEqual((await complete(running, [])).value, {error:"lease"});
    assert.deepEqual((await complete(retry, [])).value, {status:"completed",insertedCount:0});
    assert.equal((await status(829)).value.insertedCount, 0);
    assert.equal((await status(829)).value.finishedAt, (await status(829)).value.lastSuccessAt);
    assert.deepEqual((await begin(829,1)).value, {status:"already_completed"});
    const lastSuccessAt = (await status(829)).value.lastSuccessAt;
    await db.exec("reset role");
    assert.equal((await row("update hommio_community_discovery_run set scheduled_on=scheduled_on-1 where id=$1 returning id", [retry.runId])).id,retry.runId);
    await db.exec("set role service_role");
    const { value: nextDay } = await begin(829,1);
    assert.equal(nextDay.status,"running");
    assert.equal((await status(829)).value.lastSuccessAt,lastSuccessAt);
    assert.deepEqual((await complete(nextDay, [], true)).value, {status:"failed"});
    assert.equal((await status(829)).value.lastSuccessAt,lastSuccessAt);
    const { value: publishing } = await begin(829,1);
    assert.deepEqual((await complete(publishing, [withAuthor])).value, {status:"completed",insertedCount:1});
    assert.equal((await status(829)).value.insertedCount,1);
    const { value: expired } = await begin(830,1);
    await db.exec("reset role");
    await row("update hommio_community_discovery_run set lease_until=now()-interval '1 minute' where id=$1", [expired.runId]);
    assert.equal((await status(830)).value.status, "interrupted");
    const { value: fresh } = await begin(830,1);
    await row("select hommio_save_community_discovery(830,1,$1,false,1)", [rules.replace("Mosh", "Changed")]);
    assert.equal((await status(830)).value.status, "interrupted");
    assert.deepEqual((await complete(fresh, [post])).value, {error:"lease"});
    await db.exec("reset role");
    await db.exec(read("_hommio_community_next_rules.sql"));
    await db.exec(read("_hommio_community_next_rules_legacy_completed.sql"));
    const saveNow = (customer, revision, criteria) =>
      row("select hommio_save_community_discovery($1,$2,$3,false,1) value", [customer,revision,criteria]);
    const saveNext = (customer, revision, scheduledRevision, criteria) =>
      row("select hommio_save_next_community_discovery($1,$2,$3,$4) value", [customer,revision,scheduledRevision,criteria]);
    const oldRules = JSON.stringify({platforms:["YouTube"],keywords:["Mosh"],hashtags:[],accounts:[]});
    const newRules = oldRules.replace('"YouTube"', '"Instagram"');
    await row("insert into hommio_community_setting (customer_id,channel,enabled) values (832,'dtc',true)");
    await saveNow(832,0,oldRules);
    const { value: legacy } = await begin(832,1);
    assert.equal((await complete(legacy, [])).value.status, "completed");
    await row(`update hommio_community_discovery_run set started_at=null, scheduled_on=scheduled_on-1
      where id=$1`, [legacy.runId]);
    assert.deepEqual((await saveNext(832,1,null,newRules)).value, {error:"no_daily_run"});
    await row("update hommio_community_discovery_run set scheduled_on=scheduled_on+1 where id=$1", [legacy.runId]);
    await db.exec("set role service_role");
    const { value: legacySaved } = await saveNext(832,1,null,newRules);
    assert.deepEqual(legacySaved.nextRules?.criteria, JSON.parse(newRules));
    await db.exec("reset role");
    const legacyRead = await row(`select s.discovery_criteria, s.discovery_next, r.started_at
      from hommio_community_setting s join hommio_community_discovery_run r using(customer_id,channel)
      where r.id=$1`, [legacy.runId]);
    assert.deepEqual(legacyRead, {
      discovery_criteria: JSON.parse(oldRules), discovery_next: legacySaved.nextRules, started_at: null,
    });
    await row("insert into hommio_community_setting (customer_id,channel,enabled) values (831,'dtc',true)");
    await db.exec("set role authenticated");
    await assert.rejects(saveNext(831,1,null,newRules), {code:"42501"});
    await db.exec("reset role; set role service_role");
    await saveNow(831,0,oldRules);
    const { value: active } = await begin(831,1);
    assert.equal(active.status,"running");
    assert.deepEqual((await saveNow(831,1,newRules)).value,{error:"running"});
    const { value: staged } = await saveNext(831,1,null,newRules);
    assert.equal(staged.revision,1);
    assert.equal(staged.nextRules.revision,2);
    assert.deepEqual(staged.nextRules.criteria.platforms,["Instagram"]);
    assert.deepEqual((await saveNext(831,1,null,newRules)).value,{error:"revision"});
    assert.deepEqual((await complete(active,[],true)).value,{status:"failed"});
    assert.deepEqual((await saveNow(831,1,newRules)).value,{error:"scheduled"});
    const { value: sameDay } = await begin(831,1);
    assert.deepEqual((await complete(sameDay,[withAuthor])).value,{status:"completed",insertedCount:1});
    assert.deepEqual((await begin(831,2)).value,{error:"revision"});
    await db.exec("reset role");
    await row("update hommio_community_discovery_run set scheduled_on=scheduled_on-1 where id=$1", [sameDay.runId]);
    await row("update hommio_community_setting set discovery_next=jsonb_set(discovery_next,'{effectiveOn}',to_jsonb((now() at time zone 'Asia/Shanghai')::date)) where customer_id=831");
    await db.exec("set role service_role");
    const nextRules = (await rulesForDay(0,831)).value[0];
    assert.equal(nextRules.revision,2);
    assert.deepEqual(nextRules.criteria.platforms,["Instagram"]);
    assert.deepEqual((await begin(831,1)).value,{error:"revision"});
    const { value: tomorrow } = await begin(831,2);
    assert.equal(tomorrow.status,"running");
    assert.deepEqual((await complete(tomorrow,[withAuthor])).value,{status:"completed",insertedCount:0});
    await db.exec("reset role");
    assert.equal((await row("select discovery_next from hommio_community_setting where customer_id=831")).discovery_next,null);
    await db.exec("reset role");
    await db.exec(read("_hommio_community_ai_product_selection.sql"));
    const catalog = (customer, after = null) => row("select hommio_worker_daily_community_catalog($1,$2) value", [customer,after]);
    assert.equal((await catalog(828)).value.length, 2);
    assert.deepEqual((await catalog(826)).value, []);
    const firstCatalogProduct = (await catalog(828)).value[0];
    assert.equal((await catalog(828,firstCatalogProduct.id)).value.length, 1);
    const chosen = (await catalog(828)).value.find(item => item.title === "Chocolate Sea Salt");
    assert.equal(chosen.id, otherBrandProduct);
    await db.exec("set role anon");
    await assert.rejects(catalog(828), {code:"42501"});
    await db.exec("reset role");
    const { id: archivedId } = await row("select id from hommio_product where customer_id=828 and title='Archived Bar'");
    const { id: amazonId } = await row("select id from hommio_product where customer_id=828 and channel='amazon'");
    await row("update hommio_community_discovery_run set scheduled_on=scheduled_on-1 where customer_id=828 and scheduled_on is not null");
    await db.exec("set role service_role");
    const aiRun = (await begin(828,1)).value;
    assert.deepEqual((await complete(aiRun,[
      {...withAuthor,source_url:"https://www.youtube.com/watch?v=BCDEFGHIJK1",body:"Mosh, the bar in the purple wrapper.",product_id:chosen.id},
      {...withAuthor,source_url:"https://www.youtube.com/watch?v=BCDEFGHIJK2",product_id:null},
      {...withAuthor,source_url:"https://www.youtube.com/watch?v=BCDEFGHIJK3",product_id:expectedProduct},
      {...withAuthor,source_url:"https://www.youtube.com/watch?v=BCDEFGHIJK4",product_id:archivedId},
      {...withAuthor,source_url:"https://www.youtube.com/watch?v=BCDEFGHIJK5",product_id:amazonId},
    ])).value,{status:"completed",insertedCount:5});
    await db.exec("reset role");
    assert.deepEqual((await db.query("select product_id from hommio_community_post where source_url like '%BCDEFGHIJK_' order by source_url")).rows,
      [{product_id:chosen.id},{product_id:null},{product_id:null},{product_id:null},{product_id:null}]);
    // A brand-level turn-off must also prevent daily discovery from publishing or claiming more work.
    await db.exec("create table public.customer(id bigint primary key, auth_user_id uuid, status integer, nickname text)");
    await db.exec(read("_hommio_community_agreement.sql"));
    await db.exec(read("_hommio_community_switch.sql"));
    const operator = "10000000-0000-4000-8000-000000000833";
    const authorization = "Community test authorization";
    const { digest } = await row("select encode(sha256(convert_to($1,'UTF8')),'hex') digest",[authorization]);
    await row("insert into customer values (833,$1,1,'QA brand')",[operator]);
    const agreement = () => row("select hommio_accept_community_agreement(833,$1,'dtc','1.0',$2,$3,true) value",[operator,authorization,digest]);
    const switchBrand = enabled => row("select hommio_switch_community(833,$1,$2,$3) value",[operator,enabled,digest]);
    await db.exec("set role service_role");
    const accepted = (await agreement()).value;
    await saveNow(833,0,oldRules);
    assert.deepEqual((await rulesForDay(0,833)).value.map(setting=>setting.customerId),[833]);
    const { value: inFlight } = await begin(833,1);
    assert.equal(inFlight.status,"running");
    assert.deepEqual((await switchBrand(false)).value,{enabled:false});
    assert.deepEqual((await rulesForDay(0,833)).value,[]);
    assert.deepEqual((await begin(833,1)).value,{error:"authorization"});
    assert.deepEqual((await complete(inFlight,[withAuthor])).value,{status:"superseded"});
    await db.exec("reset role");
    assert.equal((await row("select count(*)::int as count from hommio_community_post where customer_id=833")).count,0);
    assert.deepEqual(await row("select to_jsonb(a) as receipt from hommio_community_agreement a where customer_id=833"),{receipt:accepted});
    await db.exec("set role service_role");
    assert.deepEqual((await switchBrand(true)).value,{enabled:true});
    assert.deepEqual((await rulesForDay(0,833)).value.map(setting=>setting.customerId),[833]);
    await db.exec("reset role");
    await db.exec("reset role; delete from hommio_discovery_worker_private.credential; set role anon");
    await assert.rejects(claim(token), { code: "42501" });
  } finally {
    await db.close();
  }
});
