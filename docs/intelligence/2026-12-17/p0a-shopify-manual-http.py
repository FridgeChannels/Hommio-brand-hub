"""Exercise PostgREST with a dedicated short-lived synthetic brand; no Shopify network access."""
import json
import secrets
import subprocess
from datetime import datetime, timezone
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import ProxyHandler, Request, build_opener

here = Path(__file__).resolve().parent
brand = 700_000_000 + secrets.randbelow(200_000_000)
shop = f"local-import-{brand}.myshopify.com"
gid = f"gid://shopify/Product/{brand}"
local = "http://127.0.0.1:58531"
http = build_opener(ProxyHandler({}))

def sql(statement):
    return subprocess.check_output(["/private/tmp/hommio-p0a-db", "-c", statement], text=True).strip()

runtime = Path(json.loads((here/"local-drill-result.json").read_text())["runtime"])
key = json.loads((runtime/"stack-runtime/manual-card/local-keys.json").read_text())["SERVICE_ROLE_KEY"]

def request(binding, title):
    body = {"p_customer": brand, "p_shop": shop, "p_binding_updated_at": binding, "p_products": [{
        "external_id": gid, "status": "active", "title": title, "tags": ["Demo"],
        "quikr_source": f"https://{shop}/products/vanilla", "url": "https://shop.example.invalid/vanilla",
    }]}
    req = Request(local+"/rest/v1/rpc/hommio_import_shopify_catalog", data=json.dumps(body).encode(),
                  headers={"Content-Type":"application/json","Authorization":"Bearer "+key,"apikey":key})
    try:
        with http.open(req,timeout=8) as response:
            return response.status, json.load(response)
    except HTTPError as error:
        return error.code, json.load(error)

assert sql("select exists(select from public.hommio_card where customer_id=9017 and sn='DEMO-P0A-QA')") == "t"
stamp = sql(f"""begin;
insert into public.customer(id,nickname) values({brand},'Local catalog acceptance');
insert into hi.scope(customer_id,channel,provider,account_ref,store_ref,scope_kind,state)
values({brand},'dtc','shopify','local-manual-import','{shop}','store','active');
insert into public.customer_shopify_config(customer_id,shop_domain,access_token_ref,status)
values({brand},'{shop}','local-fixture-only','active') returning updated_at;
commit;""")
try:
    added = request(stamp,"Vanilla import")
    updated = request(stamp,"Vanilla revised")
    stale = request("2001-01-01T00:00:00Z","Must be refused")
    assert added == (200,{"count":1,"added":1,"updated":0}), added
    assert updated == (200,{"count":1,"added":0,"updated":1}), updated
    assert stale[0] >= 400 and stale[1]["code"] == "P0001" and "connection changed" in stale[1]["message"], stale
    row = json.loads(sql(f"""select json_build_object('id',p.id,'title',p.title,'store',s.store_ref,'featured',exists(
    select from public.hommio_product_list_item i where i.customer_id=p.customer_id and i.product_id=p.id))
    from public.hommio_product p join hi.scope s on p.source_scope_id=s.scope_id and p.customer_id=s.customer_id
    where p.customer_id={brand} and p.external_id='{gid}'"""))
    assert row["title"] == "Vanilla revised" and row["store"] == shop and row["featured"]
finally:
    sql(f"""begin;
    delete from public.hommio_product_list where customer_id={brand};
    delete from public.hommio_product where customer_id={brand};
    delete from public.customer_shopify_config where customer_id={brand} and shop_domain='{shop}';
    delete from hi.scope where customer_id={brand};
    delete from public.customer where id={brand} and nickname='Local catalog acceptance';commit;""")
assert sql(f"select count(*) from public.customer where id={brand}") == "0"
out = {"at":datetime.now(timezone.utc).isoformat(),"source":"local PostgREST, synthetic input",
       "added":added,"updated":updated,"stale_http":stale[0],"stale_code":stale[1]["code"],
       "stored":row,"fixture_removed":True}
(here/"p0a-shopify-manual-http-result.json").write_text(json.dumps(out,indent=2)+"\n")
print(json.dumps(out))
