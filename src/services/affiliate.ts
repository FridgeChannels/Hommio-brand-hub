import { parseString } from "fast-csv";
import { getSupabase } from "../clients/supabase.client.js";

export function reviewedUrl(value:string, host:string) {
  const url=URL.parse(value);
  if(!url || url.protocol!=="https:" || url.host!==host || url.username || url.password || url.hash ||
     !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host) || value.length>4096 ||
     [...url.searchParams.keys()].some(k=>/^(sn|magnet_sn|order_id|email|phone|redirect(?:_url)?|return_url|destination|target|url)$/i.test(k)))
    throw Error("Check HTTPS, approved domain and tracking parameters.");
  return value;
}
export async function parseLinks(csv:string,host:string) {
  const rows:{asin:string;url:string}[]=[],seen=new Set<string>();
  for await (const row of parseString(csv,{headers:true,trim:true,ignoreEmpty:true})){
    const asin=String(row.asin).toUpperCase();
    if(!/^[A-Z0-9]{10}$/.test(asin)||seen.has(asin)||rows.length>=10000)throw Error("Expected up to 10,000 distinct ASINs.");
    seen.add(asin);
    const url=reviewedUrl(row.url,host);
    if(/(^|\.)amazon\./.test(host)&&!new URL(url).pathname.endsWith("/dp/"+asin))throw Error("Amazon ASIN mismatch.");
    rows.push({asin,url});
  }
  if(!rows.length)throw Error("Provide asin,url rows.");
  return rows;
}

export async function affiliateLinks(customer:number):Promise<Record<string,string>> {
  try {
    const {data,error}=await getSupabase().rpc("hommio_affiliate_links",{p_customer:customer});
    if(!error && data)return data;
    console.warn("Affiliate links unavailable",customer,error?.code);
  } catch { console.warn("Affiliate links unavailable",customer); }
  return {};
}
