const { test } = require("node:test");
const assert = require("node:assert/strict");
const { PGlite } = require("@electric-sql/pglite");
test("jobs deduplicate, require a real draft, enforce adoption and expiry at publish", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(
    `create role anon; create role authenticated; create role service_role;
 create table hommio_campaign(id uuid primary key, customer_id bigint,channel text,status text,draft_payload jsonb);
 ` + require("fs").readFileSync("supabase/migrations/20261214000100_hommio_banner_ai.sql", "utf8"),
  );
  const insert =
    "insert into hommio_banner_ai(customer_id,channel,opportunity,brief,state,valid_until) values (1,'dtc','berry','{}','pending',now()+interval '1 day')";
  await db.exec(insert);
  await assert.rejects(db.exec(insert), { code: "23505" });
  await assert.rejects(db.exec("update hommio_banner_ai set sent_at=now()"));
  await db.exec(
    "insert into hommio_campaign select gen_random_uuid(),1,'dtc','draft',jsonb_build_object('ai',jsonb_build_object('id',id)) from hommio_banner_ai; update hommio_banner_ai set campaign_id=(select id from hommio_campaign),sent_at=now()",
  );
  await assert.rejects(db.exec("update hommio_campaign set draft_payload='{}'"), /identity/i);
  const publish = "update hommio_campaign set status='published',draft_payload=null";
  await assert.rejects(db.exec(publish), /review/i);
  await db.exec("update hommio_banner_ai set state='adopted',valid_until=now()-interval '1 day'");
  await assert.rejects(db.exec(publish), /expired/i);
  await db.exec("update hommio_banner_ai set valid_until=now()+interval '1 day'");
  await db.exec(publish);
});
