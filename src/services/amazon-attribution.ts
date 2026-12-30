import {parseTagTemplate,tagDigest,type AmazonAutoTag} from "./amazon-tag.js";
import { parseString } from "fast-csv";
import time from "../lib/workspace-time.cjs";

const markets:Record<string,string> = {
  US:"USD", CA:"CAD", MX:"MXN", BR:"BRL", UK:"GBP", DE:"EUR", FR:"EUR", IT:"EUR", ES:"EUR",
  NL:"EUR", SE:"SEK", PL:"PLN", BE:"EUR", IN:"INR", AE:"AED", AU:"AUD", JP:"JPY", SG:"SGD",
};
export class ReportError extends Error {}
function check(condition:unknown, message:string): asserts condition {
  if (!condition) throw new ReportError(message);
}
export function reportScope(input:{market?:unknown;campaign?:unknown}) {
  const market=String(input.market??"").trim().toUpperCase().replace(/^GB$/,"UK");
  const campaign=String(input.campaign??"").trim();
  check(Object.hasOwn(markets,market) && campaign.length>0 && campaign.length<=200,"Enter a supported country code and the exact HOMMIO campaign ID.");
  return {market,campaign,currency:markets[market]!};
}
type Scope=ReturnType<typeof reportScope>;
type Row={day:string; ad_group:string; sales:string; purchases:number};
type Fields=Record<string,unknown>;
function normalize(scope:Scope,r:Fields,seen:Set<string>):Row {
  const day=String(r.date).replace(/^(\d{4})(\d{2})(\d{2})$/,"$1-$2-$3");
  check(/^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day)) &&
    new Date(day).toISOString().slice(0,10)===day && day<=time.addDays(time.day(new Date()),1),"Use a valid report date (YYYY-MM-DD).");
  const ad_group=String(r.adGroupId??"").trim();
  check(ad_group && ad_group.length<=250 && !/^(total|grand total)$/i.test(ad_group),"Provide one row per ad group, without totals.");
  check(!seen.has(day+ad_group),"Duplicate day and ad group. Upload a daily ad group report.");
  seen.add(day+ad_group);
  check(seen.size<=25000,"Split the report into smaller date ranges.");
  const sales=String(r.attributedSales14d);
  const purchases=String(r.attributedPurchases14d);
  check(/^\d{1,12}(?:\.\d{1,2}0*)?$/.test(sales) && /^\d+$/.test(purchases) && Number(purchases)<=2147483647,
    "Check sales and purchase values. Use nonnegative numbers and a decimal point.");
  check(r.currency===scope.currency,"Report currency does not match the marketplace.");
  return {day,ad_group,sales,purchases:Number(purchases)};
}

export async function manualReport(scope:Scope,csv:string) {
  check(typeof csv==="string" && csv.length<=2_000_000,"Choose a UTF-8 CSV up to 2 MB.");
  const rows:Row[]=[],seen=new Set<string>();
  try {
    const stream=parseString(csv.replace(/^\uFEFF/,""),{headers:true,trim:true,ignoreEmpty:true});
    for await (const record of stream) {
      const row:Fields={};
      for(const [key,value] of Object.entries(record))row[key.toLowerCase().replace(/[^a-z0-9]/g,"")]=value;
      check((row.campaignid??row.campaign)===scope.campaign,"Use a single HOMMIO campaign matching the entered campaign ID.");
      rows.push(normalize(scope,{
        date:row.date,adGroupId:row.adgroupid??row.adgroup,currency:row.currency??row.currencycode,
        attributedSales14d:row["14dayproductsales"]??row["14daysales"]??row.attributedsales14d??row.productsales,
        attributedPurchases14d:row["14daypurchases"]??row.attributedpurchases14d??row.purchases,
      },seen));
    }
  } catch(e) {
    if(e instanceof ReportError)throw e;
    throw new ReportError("Invalid CSV headers or row length. Use the template.");
  }
  check(rows.length,"No report rows found.");
  return rows;
}

export type AdsCredentials={profile:string;clientId:string;clientSecret:string;refreshToken:string};
export type AdsLogin=Omit<AdsCredentials,"profile">;
export function adsRegion(market:string) {
  return ["US","CA","MX","BR"].includes(market)?"NA":["AU","JP","SG"].includes(market)?"FE":"EU";
}
async function adsClient(region:string,auth:AdsLogin,transport:typeof fetch) {
  check([auth.clientId,auth.clientSecret,auth.refreshToken].every(v=>typeof v==="string" && v.trim() && v.length<=4096),
    "Enter all three Amazon Ads credentials.");
  const suffix=region==="NA"?"":region==="FE"?"-fe":"-eu";
  const host="https://advertising-api"+suffix+".amazon.com";
  const deadline=AbortSignal.timeout(120000);
  async function request<T>(url:string,init:RequestInit) {
    const response=await transport(url,{...init,redirect:"error",signal:AbortSignal.any([deadline,AbortSignal.timeout(20000)])});
    if (url === "https://api.amazon.com/auth/o2/token" && (response.status === 400 || response.status === 401)) {
      const reason = await response.json().catch(() => null) as {error?: string} | null;
      check(reason?.error !== "invalid_grant", "Amazon Ads authorization expired. Reconnect Amazon Ads.");
    }
    check(response.ok,"Amazon Ads request failed ("+response.status+"). Check Ads permissions or retry later.");
    return response.json() as Promise<T>;
  }
  const token=await request<{access_token:string}>("https://api.amazon.com/auth/o2/token",{method:"POST",body:new URLSearchParams({
    grant_type:"refresh_token",client_id:auth.clientId,client_secret:auth.clientSecret,refresh_token:auth.refreshToken,
  })});
  check(typeof token?.access_token==="string" && token.access_token,"Amazon Ads authorization failed.");
  const headers={"Authorization":"Bearer "+token.access_token,"Amazon-Advertising-API-ClientId":auth.clientId};
  const profiles=await request(host+"/v2/profiles",{headers});
  check(Array.isArray(profiles),"Unable to load Amazon Ads accounts.");
  const accounts=profiles.flatMap(p=>{
    const market=String(p?.countryCode).replace(/^GB$/,"UK");
    if(!Object.hasOwn(markets,market)||adsRegion(market)!==region||p.currencyCode!==markets[market]||
      !/^\d{1,22}$/.test(String(p.profileId)))return [];
    const seller=p.accountInfo?.type==="seller"?String(p.accountInfo.id??""):"";
    return [{id:String(p.profileId),market,seller,name:String(p.accountInfo?.name||p.accountInfo?.id||p.profileId)}];
  });
  return {accounts,host,headers,request};
}

export async function automaticAttribution(customer:number,market:string,auth:AdsCredentials,transport:typeof fetch=fetch):Promise<AmazonAutoTag>{
  const {accounts,host,headers,request}=await adsClient(adsRegion(market),auth,transport);
  const account=accounts.find(p=>p.id===auth.profile&&p.market===market);
  check(account&&/^[A-Z0-9]{5,32}$/.test(account.seller),"Choose an authorized Amazon seller account for this marketplace.");
  const options={method:"GET",headers:{...headers,"Amazon-Advertising-API-Scope":auth.profile}};
  const list=await request<{publisher?:{id:string;name:string;macroEnabled:boolean}[]}>(host+"/attribution/publishers",options);
  const publisherId=transport===fetch?process.env.AMAZON_ATTRIBUTION_PUBLISHER_ID?.trim():undefined;
  const supported=list.publisher?.filter(p=>p.macroEnabled===false && (publisherId?String(p.id)===publisherId:
    p.name?.trim().toLowerCase()==="hommio"));
  check(supported?.length===1&&/^[A-Za-z0-9_-]+$/.test(String(supported[0]?.id??"")),
    "Amazon has not confirmed a unique non-macro publisher for Hommio. Contact Hommio support. Existing links are unchanged.");
  const publisher=String(supported[0]!.id);
  const response=await request<Record<string,unknown>>(host+"/attribution/tags/nonMacroTemplateTag?"+
    new URLSearchParams({publisherIds:publisher}),options);
  // The API schema wraps the map. The published response example also shows the direct map.
  const map=response.advertiserAttributionTagMap??response;
  const advertisers=Object.values(map as Record<string,Record<string,string>>);
  const template=advertisers[0]?.[publisher];
  check(advertisers.length===1 && template && parseTagTemplate(template),
    "Amazon returned an ambiguous or unsupported Attribution template. Existing links are unchanged.");
  const campaign="HOMMIO_"+tagDigest(String(customer),market,account.seller,auth.profile);
  return {campaign,market,seller:account.seller,publisher,template};
}

export async function adsProfiles(region:string,auth:AdsLogin){
  return (await adsClient(region,auth,fetch)).accounts;
}

async function performance(auth:AdsCredentials,client:Awaited<ReturnType<typeof adsClient>>,
  now:Date,visit:(entry:Fields,start:string,end:string)=>void){
  const {headers,host,request}=client;
  const end=time.day(now),start=time.addDays(end,-29);
  const cursors=new Set<string>();
  let cursorId="";
  do {
    const page=await request<{reports:Fields[];errors?:unknown[];cursorId?:string}>(host+"/attribution/report",{method:"POST",headers:{...headers,
      "Content-Type":"application/json","Amazon-Advertising-API-Scope":auth.profile},
      body:JSON.stringify({reportType:"PERFORMANCE",groupBy:"ADGROUP",metrics:"attributedSales14d,attributedPurchases14d",
        startDate:start.replaceAll("-",""),endDate:end.replaceAll("-",""),count:1000,cursorId})});
    check(Array.isArray(page?.reports) && !page.errors?.length,"Incomplete Amazon Ads report.");
    for(const entry of page.reports) {
      check(entry?.campaignId!=null,"Amazon Ads report lacks campaign IDs.");
      visit(entry,start,end);
    }
    cursorId=page.cursorId??"";
    check(typeof cursorId==="string" && !cursors.has(cursorId) && cursors.size<250,"Incomplete Amazon Ads pagination.");
    cursors.add(cursorId);
  } while(cursorId);
}

export async function adsCampaigns(region:string,auth:AdsCredentials){
  const client=await adsClient(region,auth,fetch);
  check(client.accounts.some(p=>p.id===auth.profile),"Choose an authorized Ads account.");
  const campaigns=new Set<string>();
  await performance(auth,client,new Date(),entry=>campaigns.add(String(entry.campaignId)));
  return [...campaigns].sort();
}

export async function adsReport(scope:Scope,auth:AdsCredentials,transport:typeof fetch=fetch,now=new Date()){
  const client=await adsClient(adsRegion(scope.market),auth,transport);
  check(client.accounts.some(p=>p.id===auth.profile&&p.market===scope.market),"Amazon Ads profile, country or currency mismatch.");
  const rows:Row[]=[],seen=new Set<string>();
  await performance(auth,client,now,(entry,start,end)=>{
    if(String(entry.campaignId)!==scope.campaign)return;
    const row=normalize(scope,{...entry,currency:entry.currency??scope.currency},seen);
    check(row.day>=start && row.day<=end,"Unexpected Amazon report date.");
    rows.push(row);
  });
  return rows;
}

export function importArgs(customer:number,scope:Scope,origin:"api"|"csv"|"xlsx",started:string,rows:Row[],ref:string|null=null) {
  return {p_customer:customer,p_market:scope.market,p_campaign:scope.campaign,p_currency:scope.currency,
    p_origin:origin,p_started:started,p_rows:rows,p_ref:ref};
}

export async function uploadedReport(scope:Scope,file:{csv?:string;xlsx?:string}) {
  if(!file.xlsx)return manualReport(scope,file.csv??"");
  try {
    const bytes=Buffer.from(file.xlsx,"base64");
    check(!file.csv && bytes.length<=2_000_000,"Choose a single workbook up to 2 MB.");
    const {default:ExcelJS}=await import("exceljs");
    const book=new ExcelJS.Workbook();
    // ExcelJS expects the default SpreadsheetML namespace. Some exporters use x: instead.
    const {default:JSZip}=await import("jszip");
    const zip=await JSZip.loadAsync(bytes);
    const entries=Object.values(zip.files);
    check(entries.length<=256,"Too many parts in this workbook.");
    let size=0,changed=false;
    for(const entry of entries){
      if(entry.dir)continue;
      const chunks:Buffer[]=[];
      await new Promise<void>((resolve,reject)=>{
        const stream=entry.nodeStream("nodebuffer");
        stream.on("error",reject).on("end",resolve).on("data",(chunk:Buffer)=>{
          size+=chunk.length;
          if(size>20_000_000){
            stream.pause();
            reject(new ReportError("Workbook is too large when expanded."));
          }else chunks.push(chunk);
        });
      });
      if(!entry.name.startsWith("xl/")||!entry.name.endsWith(".xml"))continue;
      const xml=Buffer.concat(chunks).toString("utf8");
      if(xml.includes('xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"')){
        zip.file(entry.name,xml.replace(/<(\/?)x:/g,"<$1").replace("xmlns:x=","xmlns="));
        changed=true;
      }
    }
    const input=changed?await zip.generateAsync({type:"nodebuffer"}):bytes;
    await book.xlsx.load(input as unknown as Parameters<typeof book.xlsx.load>[0]);
    const sheet=book.worksheets[0];
    check(book.worksheets.length===1 && sheet && sheet.rowCount<=25001 && sheet.columnCount<=100,
      "Use one worksheet with at most 25,000 daily rows.");
    const lines:string[]=[];
    sheet.eachRow(row=>{
      const fields=Array.from({length:sheet.columnCount},(_,i)=>{
        const cell=row.getCell(i+1);
        check(!cell.formula,"Export values without formulas.");
        const value=cell.value instanceof Date?cell.value.toISOString().slice(0,10):cell.text;
        return '"'+value.replaceAll('"','""')+'"';
      });
      lines.push(fields.join(","));
    });
    return manualReport(scope,lines.join("\n"));
  } catch(e){
    if(e instanceof ReportError)throw e;
    throw new ReportError("Unable to read the Excel file. Use an unprotected .xlsx workbook.");
  }
}
