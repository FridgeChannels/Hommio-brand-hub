import { tokiHeaders, type TokiConfig } from "./toki-client.js";
import { tokiManage } from "./toki-program.js";

type Fetcher=typeof fetch;
export interface ActivityRule {
  alias:string; ruleKey:string; title:string; enabled:boolean; points:number; daily:number|null; maxPoints:number|null;
}
export interface ActivityEvent {
  id:string; occurredAt:string; operation:string; ruleKey:string; activityId:string; memberId:string; shopper:string; email:string; subject:string;
}

export class UnsupportedTokiLimit extends Error {}
export class TokiActivityMissingAfterWrite extends Error {
  constructor() {
    super("Toki returned a complete directory without the attempted activity.");
    this.name="TokiActivityMissingAfterWrite";
  }
}
export class TokiMappedSettingsMismatch extends Error {
  override name = "TokiMappedSettingsMismatch";
}
function providerAlias(alias:string) {
  // Toki strips the separators when it saves a merchant activity alias.
  return /^hommio-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(alias) ? alias.replaceAll("-", "") : alias;
}
function ownsAlias(expected:string,observed:string|null) {
  return observed===expected || observed===providerAlias(expected);
}
export function completionLimit(rule:ActivityRule) {
  if (rule.ruleKey==="first_nfc_tap" || rule.ruleKey==="connect_shopify") return {fixed:{amount:"1"}};
  if (rule.ruleKey==="monthly_nfc_goal") return {perMonth:{amount:"1",resetType:"dayOfMonth",dayOfMonth:1}};
  if (rule.ruleKey==="open_card") return {perDay:{amount:"1"}};
  if (rule.maxPoints != null && rule.maxPoints>0 && rule.points>0) {
    if (rule.maxPoints%rule.points!==0 || rule.daily!=null) {
      if(!rule.enabled)return {unlimited:true};
      throw new UnsupportedTokiLimit("This cap cannot be represented by a Toki completion limit.");
    }
    return {fixed:{amount:String(rule.maxPoints/rule.points)}};
  }
  return rule.daily ? {perDay:{amount:String(rule.daily)}} : {unlimited:true};
}

export function activityConfiguration(rule:ActivityRule,storeCreditId:string|null=null) {
  const display={name:rule.title,description:"",image:"",iconImage:""};
  return {alias:providerAlias(rule.alias),status:rule.enabled && rule.points>0?"active":"draft",automaticallyApprove:true,
    preventReSubmissions:false,display,limits:{completionsLimit:completionLimit(rule),startDate:null,endDate:null,completionUtcHour:null},
    configuration:{nONINTEGRATIONCUSTOM:{rules:{externalUrl:""},
      rewards:[{segment:null,description:"",displayRule:{...display,custom:false},
        configuration:{fixed:{amount:String(rule.points),storeCreditId,isOneTimeRewardChoice:{true:true}}}}]}}};
}
type PageInfo={hasNextPage:boolean;endCursor:string|null};
function advance(page:PageInfo, seen:Set<string>) {
  if (!page || typeof page.hasNextPage!=="boolean") throw new Error("Toki pagination incomplete");
  if (!page.hasNextPage) return null;
  if (!page.endCursor || seen.has(page.endCursor)) throw new Error("Invalid Toki cursor");
  seen.add(page.endCursor);
  return page.endCursor;
}
function verifyShop(owner:{domain:string},shop:string) {
  if (owner?.domain?.toLowerCase()!==shop) throw new Error("Toki store mismatch");
}
const detailFields=`id updatedAt status configuration { alias
  limits { completionsLimit { __typename ... on TokiCompletionsLimitFixed {amount} ... on TokiCompletionsLimitPerDay {amount} ... on TokiCompletionsLimitPerMonth {amount resetType dayOfMonth} } }
  configuration { __typename ... on TokiActivityNonIntegrationCustomCase { rewards { configuration { __typename ... on TokiFixedReward {amount storeCreditId} } } } }
}`;
interface Activity {id:string; updatedAt:string; status:string; configuration:{
  alias:string;limits:{completionsLimit:{__typename:string;amount?:string;resetType?:string;dayOfMonth?:number}};
  configuration:{__typename:string;rewards?:{configuration:{__typename:string;amount?:string;storeCreditId?:string|null}}[]};
}}
async function readActivity(config:TokiConfig,shop:string,id:string,fetcher:Fetcher) {
  const page=await tokiManage<{shop:{domain:string};activity:Activity|null}>(config,shop,
    `query HommioActivity($id:String!){shop{domain} activity(id:$id){${detailFields}}}`,{id},fetcher);
  verifyShop(page.shop,shop);
  if(page.activity?.id!==id)throw new Error("Mapped activity is missing");
  return page.activity;
}
async function defaultCreditId(config:TokiConfig,shop:string,fetcher:Fetcher) {
  const result=await tokiManage<{shop:{domain:string};loyaltySettings:{loyaltySettings:{storeCreditName:string|null}};
    storeCredits:{list:{id:string;name:string}[]}}>(config,shop,
    `query HommioDefaultCredit {shop{domain} loyaltySettings{loyaltySettings{storeCreditName}} storeCredits{list{id name}}}`,{},fetcher);
  verifyShop(result.shop,shop);
  const defaultName=result.loyaltySettings?.loyaltySettings?.storeCreditName;
  const credits=result.storeCredits?.list?.filter(item=>item.name===defaultName);
  return defaultName && credits?.length===1 ? credits[0]!.id : null;
}
async function matches(config:TokiConfig,shop:string,rule:ActivityRule,activity:Activity,fetcher:Fetcher) {
  const form=activityConfiguration(rule),limit=activity.configuration.limits.completionsLimit;
  const [kind,value]=Object.entries(form.limits.completionsLimit)[0]!;
  const expected="TokiCompletionsLimit"+kind[0]!.toUpperCase()+kind.slice(1);
  const rewards=activity.configuration.configuration.rewards;
  const sameSettings=ownsAlias(rule.alias,activity.configuration.alias) && activity.status===form.status && limit.__typename===expected &&
    (typeof value==="boolean" || limit.amount===value.amount) &&
    (kind!=="perMonth" || (limit.resetType==="dayOfMonth" && limit.dayOfMonth===1)) &&
    activity.configuration.configuration.__typename==="TokiActivityNonIntegrationCustomCase" &&
    rewards?.length===1 && rewards[0]?.configuration.__typename==="TokiFixedReward" &&
    Number(rewards[0].configuration.amount)===rule.points;
  if(!sameSettings)return false;
  const credit=rewards?.[0]?.configuration.storeCreditId;
  return credit==null || await defaultCreditId(config,shop,fetcher)===credit;
}
export async function checkActivity(config: TokiConfig, shop: string, rule: ActivityRule, id: string, fetcher: Fetcher = fetch) {
  const activity = await readActivity(config, shop, id, fetcher);
  return matches(config, shop, rule, activity, fetcher);
}

async function findActivity(config:TokiConfig,shop:string,alias:string,fetcher:Fetcher) {
  const seen=new Set<string>(); let after:string|null=null, found:string|null=null;
  do {
    const data:{shop:{domain:string};activities:{nodes:{id:string;configuration:{alias:string|null}}[];pageInfo:PageInfo}}=await tokiManage(config,shop,
      `query HommioOwnedActivity($after:String){shop{domain} activities(types:[NON_INTEGRATION_CUSTOM],first:100,after:$after){nodes{id configuration{alias}} pageInfo{hasNextPage endCursor}}}`,{after},fetcher);
    verifyShop(data.shop,shop);
    for(const row of data.activities.nodes)if(ownsAlias(alias,row.configuration.alias)){
      if(found)throw new Error("Toki returned multiple activities for this rule");
      found=row.id;
    }
    after=advance(data.activities.pageInfo,seen);
  } while(after);
  return found;
}

export async function syncActivity(config:TokiConfig,shop:string,rule:ActivityRule,mappedId:string|null,
  verifyOnly:boolean,fetcher:Fetcher=fetch,beforeWrite:()=>Promise<void>=async()=>{}) {
  const id=mappedId ?? await findActivity(config,shop,rule.alias,fetcher);
  const current=id ? await readActivity(config,shop,id,fetcher) : null;
  if(current && !ownsAlias(rule.alias,current.configuration.alias))throw new Error("Toki activity ownership changed");
  if(current && await matches(config,shop,rule,current,fetcher))return current.id;
  if(verifyOnly) {
    if(mappedId && current?.updatedAt && rule.ruleKey==="open_card" && await defaultCreditId(config,shop,fetcher)){
      throw new TokiMappedSettingsMismatch("Awaiting Toki confirmation of the previous write");
    }
    if(!mappedId && !id)throw new TokiActivityMissingAfterWrite();
    throw new Error("Awaiting Toki confirmation of the previous write");
  }
  if(!current && !rule.enabled)return null;
  const credit=await defaultCreditId(config,shop,fetcher);
  if(!credit)throw new Error("Toki did not identify the default points currency");
  const form=activityConfiguration(rule,credit);
  await beforeWrite();
  const mutation=current ? "activityUpdate" : "activityCreate";
  const input=current ? {id:current.id,configuration:{...form,id:current.id,updatedAt:current.updatedAt}} : {configuration:form};
  const response=await tokiManage<Record<string,{id:string}>>(config,shop,
    `mutation HommioWriteActivity($input:${current?"TokiActivityUpdateInput":"TokiActivityCreateInput"}!){${mutation}(input:$input){ id }}`,
    {input},fetcher);
  const saved=response[mutation]?.id;
  if(!saved || (id && saved!==id))throw new Error("Toki did not confirm the activity ID");
  if(!await matches(config,shop,rule,await readActivity(config,shop,saved,fetcher),fetcher)) throw new Error("Toki did not confirm the saved settings");
  return saved;
}

export async function completeActivity(config:TokiConfig,shop:string,event:ActivityEvent,fetcher:Fetcher=fetch) {
  const response=await fetcher(config.apiUrl+"/external/activities/"+encodeURIComponent(event.activityId)+"/complete",{
    method:"POST",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(8000),headers:{...tokiHeaders(config.apiKey),"X-Shop-Domain":shop},
    body:JSON.stringify({email:event.email,additionalFields:{hommioEventId:event.id,hommioOccurredAt:event.occurredAt,
      hommioOperationId:event.operation,hommioShopifyCustomerId:event.shopper,hommioAction:event.ruleKey,
      ...(event.subject?{hommioSubject:event.subject}:{})}}),
  });
  if(!response.ok)throw new Error("Toki did not confirm the completion");
  const data=await response.json() as {activityCompletionId?:string};
  if(typeof data.activityCompletionId!=="string" || !data.activityCompletionId)throw new Error("Missing Toki completion receipt");
  return data.activityCompletionId;
}

interface Receipt {id:string;activityId:string;userId:string;verificationStatus:"approved"|"pending"|"denied";rewardAmount?:number|null;
  additionalFields:Record<string,unknown>|null}
export async function findCompletion(config:TokiConfig,shop:string,event:ActivityEvent,fetcher:Fetcher=fetch):Promise<Receipt|null> {
  let after:string|null=null; const seen=new Set<string>();
  do {
    const data:{shop:{domain:string};activity:{id:string;activityCompletions:{nodes:Receipt[];pageInfo:PageInfo}}}=await tokiManage(config,shop,
      `query HommioVerifyCompletion($id:String!,$user:ID!,$after:String){shop{domain} activity(id:$id){ id activityCompletions(userId:$user,first:100,after:$after){
        nodes{id activityId userId verificationStatus rewardAmount additionalFields} pageInfo{hasNextPage endCursor}}}}`,
      {id:event.activityId,user:event.memberId,after},fetcher);
    verifyShop(data.shop,shop);
    if (data.activity?.id!==event.activityId)throw new Error("Invalid Toki activity receipt");
    const connection=data.activity.activityCompletions;
    const receipt=connection.nodes.find(x=>x.activityId===event.activityId && x.userId===event.memberId && x.additionalFields?.hommioEventId===event.id &&
      x.additionalFields.hommioOccurredAt===event.occurredAt);
    if(receipt)return receipt;
    after=advance(connection.pageInfo,seen);
  } while(after);
  return null;
}

type StoreActivity = {
  id:string; status:string;
  configuration:Activity["configuration"] & { display: {name:string} };
};

// Comparison only. Never return a write target or claim an external activity by name.
export async function readStoreActivities(config:TokiConfig,shop:string,linked:Set<string>,fetcher:Fetcher=fetch) {
  const query = `query HommioStoreActivities($after:String) {
    shop { domain }
    activities(types:[NON_INTEGRATION_CUSTOM],first:100,after:$after) {
      nodes { id status configuration { alias display { name }
        limits { completionsLimit { __typename ... on TokiCompletionsLimitFixed {amount}
          ... on TokiCompletionsLimitPerDay {amount}
          ... on TokiCompletionsLimitPerMonth {amount resetType dayOfMonth} } }
        configuration { ... on TokiActivityNonIntegrationCustomCase {
          rewards { configuration { ... on TokiFixedReward {amount storeCreditId} } }
        } }
      } }
      pageInfo { hasNextPage endCursor }
    }
  }`;
  const seen=new Set<string>();
  const activities:{name:string;points:number;limit:string}[]=[];
  let after:string|null=null;
  let credit:Promise<string|null>|undefined;
  do {
    const page:{shop:{domain:string};activities:{nodes:StoreActivity[];pageInfo:PageInfo}} =
      await tokiManage(config,shop,query,{after},fetcher);
    verifyShop(page.shop,shop);
    for (const row of page.activities.nodes) {
      const cfg=row.configuration;
      if (linked.has(row.id) || row.status!=="active" || !/^hommio[a-f0-9]{32}$/i.test(cfg.alias??"")) continue;
      const rewards=cfg.configuration.rewards;
      if (rewards?.length!==1) continue;
      const reward=rewards[0]!.configuration;
      const points=Number(reward.amount);
      const limit=cfg.limits.completionsLimit;
      const name=cfg.display?.name?.trim();
      if (!name || !Number.isSafeInteger(points) || points<=0) continue;
      if (reward.storeCreditId && reward.storeCreditId!==await (credit??=defaultCreditId(config,shop,fetcher))) continue;
      const kind=limit.__typename==="TokiCompletionsLimitPerMonth" && limit.amount==="1" &&
        limit.resetType==="dayOfMonth" && limit.dayOfMonth===1 ? "perMonth" :
        limit.__typename==="TokiCompletionsLimitFixed" && limit.amount==="1" ? "once" :
        limit.__typename==="TokiCompletionsLimitPerDay" && limit.amount==="1" ? "perDay" : null;
      if (kind) activities.push({name,points,limit:kind});
    }
    after=advance(page.activities.pageInfo,seen);
  } while (after);
  return activities;
}
