import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { expect, it } from "vitest";

it("atomically clears only the revoked grant, remains retryable after a Vault error and permits a new grant", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create table customer_klaviyo_config(customer_id bigint primary key, oauth_token_ref text, oauth_refresh_ref text,
        scopes text, token_expires_at timestamptz, account_name text, account_email text, updated_at timestamptz);
      create table credentials(ref text primary key);
      insert into customer_klaviyo_config values (828,'a','r','profiles:read',now(),'QA','qa@example.test');
      insert into credentials values ('a'),('r'),('other');
      create function fc_vault_delete_secret(text) returns void language plpgsql as $$
        begin delete from credentials where ref=$1; if $1='r' then raise exception 'vault busy'; end if; end $$;
      alter function fc_vault_delete_secret(text) set search_path=public;
    `);
    await db.exec(await readFile("supabase/migrations/20261222033737_hommio_disconnect_klaviyo.sql","utf8"));
    const scalar = async (expression:string) => (await db.query<{v:unknown}>("select "+expression+" as v")).rows[0].v;
    const release = () => scalar("hommio_disconnect_klaviyo(828,'a','r')");
    expect(await scalar("has_function_privilege('authenticated','hommio_disconnect_klaviyo(bigint,text,text)','execute')")).toBe(false);
    expect(await scalar("hommio_disconnect_klaviyo(828,'old','r')")).toBe(false);
    await expect(release()).rejects.toThrow("vault busy");
    expect(await scalar("(select count(*)::int from credentials)")).toBe(3);
    expect(await scalar("(select oauth_refresh_ref from customer_klaviyo_config)")).toBe("r");
    await db.exec("create or replace function fc_vault_delete_secret(text) returns void language sql as 'delete from public.credentials where ref=$1'");
    expect(await release()).toBe(true);
    expect(await scalar("(select ref from credentials)")).toBe("other");
    expect(await scalar("(select coalesce(oauth_token_ref,oauth_refresh_ref,account_name,account_email,scopes) from customer_klaviyo_config)")).toBeNull();
    await db.exec("update customer_klaviyo_config set oauth_token_ref='new-a', oauth_refresh_ref='new-r'");
    expect(await release()).toBe(false);
    expect(await scalar("(select oauth_token_ref from customer_klaviyo_config)")).toBe("new-a");
  } finally { await db.close(); }
}, 20000);
