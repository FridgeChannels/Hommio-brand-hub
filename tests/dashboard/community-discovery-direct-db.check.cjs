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
        id uuid, customer_id bigint, channel text, tags text[], title text, url text, image_url text, price text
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
    await db.exec("reset role; delete from hommio_discovery_worker_private.credential; set role anon");
    await assert.rejects(claim(token), { code: "42501" });
  } finally {
    await db.close();
  }
});
