import {createHash} from "node:crypto";

export type AmazonAutoTag={
  campaign:string; market:string; seller:string; publisher:string; template:string; store?:string;
};
export const tagDigest=(...parts:string[])=>createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0,32);
const domains:Record<string,string>={US:"com",CA:"ca",MX:"com.mx",UK:"co.uk",DE:"de",FR:"fr",ES:"es",IT:"it",NL:"nl",
  BR:"com.br",IN:"in",SE:"se",PL:"pl",BE:"com.be",AE:"ae",AU:"com.au",JP:"co.jp",SG:"sg"};

export function parseTagTemplate(input:unknown){
  if(typeof input!=="string"||!input.startsWith("?")||input.length>2048||input.includes("#"))return null;
  const params=new URLSearchParams(input);
  if(params.size!==6||!/^maas_[a-z0-9_]+$/i.test(params.get("maas")??"")||
    params.get("ref_")!=="aa_maas"||params.get("tag")!=="maas"||
    params.get("aa_campaignid")!=="{campaignId}"||params.get("aa_adgroupid")!=="{adGroupId}"||
    params.get("aa_creativeid")!=="{creativeId}")return null;
  return params;
}

export function automaticParams(tags:AmazonAutoTag[]|undefined,url:URL,market:string,verified:boolean,source?:string){
  if(!tags?.length||url.hash)return null;
  const product=verified && /^\/(?:[^/]+\/)?(?:dp|gp\/product)\/[A-Z0-9]{10}\/?$/.test(url.pathname);
  const store=/^\/stores\/.+/.test(url.pathname);
  if(!product&&!store)return null;
  const matches=tags.filter(t=>domains[t.market]===market && (product?
    url.searchParams.getAll("smid").length===1 && url.searchParams.get("smid")===t.seller:
    t.store===url.href));
  if(matches.length!==1)return null;
  const tag=matches[0]!;
  const params=parseTagTemplate(tag.template);
  if(!params||!/^HOMMIO_[a-f0-9]{32}$/.test(tag.campaign))return null;
  const group=source==="amazon_quikr"?"quikr":source;
  const placement=group&&["banner","for_you","community","quikr","shopping_list"].includes(group)?group:"product";
  params.set("aa_campaignid",tag.campaign);
  params.set("aa_adgroupid",placement);
  params.set("aa_creativeid","hm_"+tagDigest(tag.campaign,placement,url.href));
  return params;
}
