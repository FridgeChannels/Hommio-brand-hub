import {readSharedAudiences} from "../repositories/shared-audiences.js";
import type {IncomingMessage,ServerResponse} from "node:http";
import {getSupabase} from "../clients/supabase.client.js";
import {AuthError} from "../lib/auth/errors.js";
import {isUuid} from "../repositories/hommio-brand.repo.js";
import {recipeLibrary} from "../repositories/hommio-recipes.repo.js";
import {readCommunityAvailability} from "../repositories/community-availability.repo.js";
import {newPreviewCardId,previewCardLifetime,readPreviewCommunity} from "./experience-preview.js";
import {getCardQuikrShortcuts,quikrDeliveryUrl,readQuikrDocumentForSearch} from "./card-quikr-shortcuts.js";
import {matchQuikrGuide} from "../hommio/quikr-interpret.js";
import {brandChannels} from "./brand-channel.js";
import {bannerShopOrigins,forYouData,hasCampaignBanner,resolveCampaignBannerDetails,includeBrandDefault,resolveDefaultBanner} from "./for-you-data.js";
import {requireCurrentCustomer} from "./tenant-context.js";
import {errorJson,json,readJsonBody,toErrorMessage} from "./http.js";

class InvalidProfile extends Error {}
const object=(value:unknown):value is Record<string,unknown>=>value!==null&&typeof value==="object"&&!Array.isArray(value);

export function profileInput(body:unknown) {
  if (!object(body)||Object.keys(body).some(k=>!["channel","box","facts","at","draft","previous"].includes(k))) throw new InvalidProfile("Invalid profile.");
  const {channel,box=null,facts={},at=null,draft=null,previous=null}=body;
  if (channel!=="dtc"&&channel!=="amazon") throw new InvalidProfile("Choose a channel.");
  if (box!==null&&(typeof box!=="string"||!isUuid(box))) throw new InvalidProfile("Choose one batch.");
  if (!object(facts)||Object.keys(facts).length>15||Object.entries(facts).some(([key,v])=>
    (channel!=="dtc"&&["toki_tier","klaviyo_segment"].includes(key))||!Array.isArray(v)||(v.length===0&&key!=="klaviyo_segment")||v.length>100||
    v.some(x=>typeof x!=="string"||!x.trim()||x.length>260))) throw new InvalidProfile("Choose valid profile facts.");
  if (at!==null&&(typeof at!=="string"||!Number.isFinite(Date.parse(at)))) throw new InvalidProfile("Choose a preview time.");
  if (draft!==null&&(!object(draft)||Object.keys(draft).some(k=>!["id","snapshot"].includes(k))||
    (draft.id!=null&&(typeof draft.id!=="string"||!isUuid(draft.id)))||(draft.snapshot!=null&&!object(draft.snapshot))||
    (!draft.id&&!draft.snapshot))) throw new InvalidProfile("Choose one draft.");
  if(previous!==null&&(!object(previous)||channel!=="dtc"||Object.keys(previous).some(k=>k!=="surveyId"&&k!=="at")||
    typeof previous.surveyId!=="string"||!isUuid(previous.surveyId)||typeof previous.at!=="string"||
    !Number.isFinite(Date.parse(previous.at))||Date.parse(previous.at)>(at===null?Date.now():Date.parse(at))))throw new InvalidProfile("Choose a valid previous submission time.");
  return {channel:channel as "dtc"|"amazon",box,facts,at,draft,previous};
}

type PreviewSession = {
  owner: number; actor: string; channel: "dtc"|"amazon"; expiresAt: number;
  surveyIds: string[]; productIds: Set<string>; campaignIds: Set<string>;
};
const sessions=new Map<string,PreviewSession>();

export async function readProfileScene(owner:number,input:ReturnType<typeof profileInput>,actor:string) {
  const [scene,communityAvailable]=await Promise.all([
    getSupabase().rpc(input.previous?"hommio_profile_for_you_history":"hommio_profile_for_you_read",{...(input.previous&&{p_previous:input.previous}),p_customer:owner,p_channel:input.channel,p_box:input.box,p_facts:input.facts,p_at:input.at,p_draft:input.draft}),
    readCommunityAvailability(owner,input.channel),
  ]);
  if(scene.error)throw scene.error;
  let fallback: ReturnType<typeof resolveDefaultBanner> | undefined;
  const view=async (data:typeof scene.data)=> {
    const matched=hasCampaignBanner(data);
    if(matched)data={...data,banners:await resolveCampaignBannerDetails(owner,data,scene.data.presentation)};
    if(!matched||includeBrandDefault(data.banners)) {
      const banner=await (fallback ??= resolveDefaultBanner(owner,input.channel,data.campaignIds?.length ? [] : data.banners,
        bannerShopOrigins(data,scene.data.presentation)));
      data={...data,banners:[...(matched?data.banners:[]),{...banner,title:banner.title || scene.data.presentation?.appearance?.name || data.brand}]};
    }
    return {home:{...forYouData(data,scene.data.presentation),communityAvailable},placements:data.placements};
  };
  const session=newPreviewCardId(),now=Date.now(),expiresAt=now+previewCardLifetime;
  const [published,projected]=await Promise.all([view(scene.data.published),scene.data.projected?view(scene.data.projected):null]);
  const surveys = Array.isArray(scene.data.surveys) ? scene.data.surveys as {id:string;reason:string|null}[] : [];
  const shown=projected??published;
  for(const [id,entry] of sessions)if(entry.expiresAt<=now)sessions.delete(id);
  if(sessions.size>=512)sessions.delete(sessions.keys().next().value!);
  sessions.set(session,{owner,actor,channel:input.channel,expiresAt,surveyIds:surveys.filter(s=>!s.reason&&isUuid(s.id)).map(s=>s.id),
    productIds:new Set(shown.home.products.map(p=>"product:"+p.id)),
    campaignIds:new Set((shown.placements as {campaignId:string;position?:number}[])
      .filter(p=>p.position&&p.position<=5).map(p=>"campaign:"+p.campaignId))});
  return {session,expiresAt,at:scene.data.at,...(input.channel==="dtc"&&{surveys}),published,projected,draftIssue:scene.data.draftIssue};
}

async function readPreviewSection(session:PreviewSession,id:string,page:string|null,question?:string) {
  const {owner,channel,surveyIds,productIds,campaignIds}=session;
  if(page==="shopping"){
    const recipes=await recipeLibrary(owner,channel,false);
    return {recipes:(recipes??[]).map(recipe=>({...recipe,ingredients:recipe.ingredients.map(ingredient=>({
      ...ingredient,product:ingredient.product&&{...ingredient.product,url:null},
    }))}))};
  }
  if(page==="community")return {posts:await readPreviewCommunity(owner,channel)};
  if(page==="quikr"){
    const shortcuts=await getCardQuikrShortcuts(owner,channel);
    return {shortcuts:shortcuts.filter(item=>channel==="dtc"||item.id!=="coupons")
      .map(({id,label,url})=>({id,label,url:quikrDeliveryUrl(url)}))};
  }
  if(page==="quikr-search"&&question){
    const doc=await readQuikrDocumentForSearch(owner,channel);
    const entries=doc.entries.flatMap(entry=>{
      if(entry.source==="coupon")return [];
      if(entry.source==="product")return productIds.has(entry.id)?[entry]:[];
      if(entry.source==="campaign")return campaignIds.has(entry.id)?[{...entry,url:"/p/"+id}]:[];
      if(entry.id==="shortcut:products")return [{...entry,url:"/p/"+id+"/quikr"}];
      if(entry.id==="shortcut:coupons")return channel==="dtc"?[{...entry,url:"/p/"+id+"/coupons"}]:[];
      return quikrDeliveryUrl(entry.url)?[entry]:[];
    });
    return matchQuikrGuide(doc.body,entries,question);
  }
  if(page==="surveys"&&channel==="dtc"){
    if(!surveyIds.length)return {surveys:[]};
    const {data,error}=await getSupabase().from("hommio_survey")
      .select("id,title,points,hommio_survey_question(id,prompt,required,options,position,question_type,rating_scale)")
      .eq("customer_id",owner).eq("channel",channel).in("id",surveyIds);
    if(error)throw error;
    return {surveys:surveyIds.flatMap(id=>{
      const row=data?.find(s=>s.id===id);
      return row?[{id,title:row.title,points:row.points??0,questions:row.hommio_survey_question
        .sort((a,b)=>a.position-b.position||a.id.localeCompare(b.id))
        .map(({id,prompt,required,options,question_type,rating_scale})=>({id,prompt,required,options,
          questionType:question_type,ratingScale:rating_scale}))}]:[];
    })};
  }
  throw new InvalidProfile("Choose a preview section.");
}

export async function handleProfilePreview(req:IncomingMessage,res:ServerResponse,url:URL) {
  const options=url.pathname==="/api/admin/profile-preview/options";
  const section=url.pathname==="/api/admin/profile-preview/section";
  res.setHeader("Cache-Control","private, no-store");
  try {
    if(req.method==="POST"&&(req.headers["sec-fetch-site"]==="cross-site"||req.headers["content-type"]?.split(";")[0]!=="application/json"))
      return errorJson(res,403,"A same-origin JSON request is required.");
    const {customer,authUser}=await requireCurrentCustomer(req,res);
    const owner=Number(customer.id);
    if(section){
      const {channel}=profileInput({channel:url.searchParams.get("channel")});
      if(!brandChannels(customer.product_line).includes(channel))return errorJson(res,403,"This channel is unavailable.");
      const page=url.searchParams.get("page");
      if(req.method!==(page==="quikr-search"?"POST":"GET"))return errorJson(res,405,"Method not allowed.");
      const id=url.searchParams.get("preview")||"",preview=sessions.get(id);
      if(!preview||preview.expiresAt<=Date.now()||preview.owner!==owner||preview.actor!==authUser.id||preview.channel!==channel)
        return errorJson(res,404,"This preview expired or is unavailable.");
      const body=req.method==="POST"?await readJsonBody<{question?:unknown}>(req,4000):null;
      if(body&&(typeof body.question!=="string"||!body.question.trim()||body.question.length>500))
        return errorJson(res,400,"Enter a short question.");
      return json(res,200,await readPreviewSection(preview,id,page,body?.question as string|undefined));
    }
    if (!(req.method==="GET"||(!options&&req.method==="POST"))) return errorJson(res,405,"Method not allowed.");
    const input=profileInput(req.method==="GET"?{channel:url.searchParams.get("channel")}:await readJsonBody(req,200_000));
    const db=getSupabase(),scope={p_customer:owner,p_channel:input.channel};
    if (options) {
      const mode=url.searchParams.get("scope");
      if (mode==="dimensions") {
        const catalog=await db.rpc("hommio_sn_group_editor",scope);
        if(catalog.error)throw catalog.error;
        return json(res,200,catalog.data);
      }
      const rules=(groups:unknown)=>Array.isArray(groups)?groups.map(({id,name,type,cardScope,batchIds,filters,exclusions,audienceId})=>
        ({id,name,type,cardScope,batchIds,filters,exclusions,audienceId})):null;
      const published=(rows:{id:string;name:string;liveGroups:unknown}[])=>({
        publishedGroups:Object.fromEntries(rows.map(r=>[r.id,rules(r.liveGroups)??[]])),
        publishedNames:Object.fromEntries(rows.map(r=>[r.id,r.name])),
      });
      if(mode==="picker"){
        const [sharedAudiences,legacy]=await Promise.all([
          readSharedAudiences(owner,input.channel),
          db.from("hommio_campaign").select("id,name,liveGroups:sn_groups").eq("customer_id",owner)
            .eq("channel",input.channel).eq("status","published").not("sn_groups","is",null).order("updated_at",{ascending:false}),
        ]);
        if(legacy.error)throw legacy.error;
        return json(res,200,{sharedAudiences,...published(legacy.data??[]),needsDimensions:true,batches:[],filters:[],drafts:[]});
      }
      const [catalog,drafts]=await Promise.all([
        db.rpc("hommio_sn_group_editor",scope),
        db.from("hommio_campaign").select("id,name,status,updated_at,draftName:draft_payload->>name,liveGroups:sn_groups,startsAt:draft_payload->>startsAt,endsAt:draft_payload->>endsAt,groups:draft_payload->audienceGroups,legacyRules:draft_payload->audience")
          .eq("customer_id",owner).eq("channel",input.channel).or("status.eq.published,draft_payload.not.is.null").order("updated_at",{ascending:false}),
      ]);
      if(catalog.error||drafts.error)throw catalog.error||drafts.error;
      const rows=drafts.data??[];
      return json(res,200,{...catalog.data,...published(rows.filter(r=>r.status==="published"&&r.liveGroups)),
        drafts:rows.filter(r=>r.draftName!=null).map(r=>({id:r.id,name:r.draftName||r.name,updated_at:r.updated_at,
          startsAt:r.startsAt,endsAt:r.endsAt,groups:rules(r.groups),audience:r.groups?undefined:r.legacyRules}))});
    }
    json(res,200,await readProfileScene(owner,input,authUser.id));
  } catch(error) {
    const invalid=error instanceof InvalidProfile||error instanceof SyntaxError||object(error)&&error.code==="22023";
    const status=error instanceof AuthError?error.statusCode:invalid?400:500;
    errorJson(res,status,status===500?"Preview could not load. Try again.":toErrorMessage(error,"Preview unavailable."));
  }
}
