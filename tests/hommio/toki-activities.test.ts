import { expect,it,vi } from "vitest";
import { completionLimit, activityConfiguration, completeActivity, findCompletion, syncActivity } from "../../src/integrations/toki-activities.js";
const cfg={apiUrl:"https://api.buildwithtoki.com",apiKey:"test-access"};
const shop="qa.myshopify.com";
const rule={alias:"hommio-test-owned",ruleKey:"add_shopping_item",enabled:true,points:12,daily:2,maxPoints:null,title:"Add an item"};
const event={id:"630b9a0d-7cca-4668-9195-936f469d8490",occurredAt:"2026-12-05T03:59:50Z",memberId:"user1",shopper:"17",email:"a@example.test",activityId:"A",operation:"operation-1",ruleKey:"add_shopping_item",subject:"item-id"};
it("configures the native custom activity fixed reward and limits",()=>{
 const form=activityConfiguration(rule);
 expect(form.configuration.nONINTEGRATIONCUSTOM.rewards[0].configuration.fixed.amount).toBe("12");
 expect(form.configuration.nONINTEGRATIONCUSTOM.rules).toEqual({externalUrl:""});
 expect(form.configuration.nONINTEGRATIONCUSTOM.rewards[0]).toMatchObject({
   displayRule:{custom:false,name:rule.title,description:"",image:""},description:"",segment:null,
 });
 expect(form.limits.completionsLimit).toEqual({perDay:{amount:"2"}});
 expect(completionLimit({...rule,ruleKey:"first_nfc_tap"})).toEqual({fixed:{amount:"1"}});
 expect(completionLimit({...rule,ruleKey:"survey:ABC",daily:null,maxPoints:36})).toEqual({fixed:{amount:"3"}});
 expect(()=>completionLimit({...rule,ruleKey:"survey:ABC",daily:null,maxPoints:35})).toThrow();
});
it("sends event time and operation to the verified member without any amount override",async()=>{
 const f=vi.fn().mockResolvedValue(Response.json({activityCompletionId:"receipt-A"}));
 expect(await completeActivity(cfg,shop,event,f)).toBe("receipt-A");expect(f).toHaveBeenCalledTimes(1);
 const [url,init]=f.mock.calls[0];expect(url).toBe(cfg.apiUrl+"/external/activities/A/complete");
 expect(JSON.parse(init.body)).toEqual({email:event.email,additionalFields:{hommioEventId:event.id,hommioOccurredAt:event.occurredAt,hommioOperationId:event.operation,hommioShopifyCustomerId:event.shopper,hommioAction:event.ruleKey,hommioSubject:event.subject}});
});
it("reconciles an ambiguous POST by exact event, store, member, activity, and timestamp",async()=>{
 const observed={id:"receipt-A",userId:"user1",activityId:"A",additionalFields:{hommioEventId:event.id,hommioOccurredAt:event.occurredAt},verificationStatus:"approved"};
 const f=vi.fn().mockResolvedValueOnce(Response.json({data:{shop:{domain:shop},activity:{id:"A",activityCompletions:{nodes:[observed],pageInfo:{hasNextPage:false,endCursor:null}}}}}));
 expect(await findCompletion(cfg,shop,event,f)).toMatchObject({id:"receipt-A",verificationStatus:"approved"});
 expect(JSON.parse(f.mock.calls[0][1].body).query).not.toContain("mutation");
});
it("refuses to update a vendor activity not owned by the mapped rule",async()=>{
 const f=vi.fn().mockResolvedValue(Response.json({data:{shop:{domain:shop},activity:{id:"A",configuration:{alias:"merchant-managed"}}}}));
 await expect(syncActivity(cfg,shop,rule,"A",false,f)).rejects.toThrow();
 expect(f).toHaveBeenCalledTimes(1);
});
const liveStyleRule={...rule,alias:"hommio-4c054b7c-3daa-47c7-b809-0762a69f9742",ruleKey:"survey:ABC",points:10,daily:null,maxPoints:10};
const liveStyleActivity={id:"QA",updatedAt:"time",status:"active",configuration:{alias:"hommio4c054b7c3daa47c7b8090762a69f9742",
  limits:{completionsLimit:{__typename:"TokiCompletionsLimitFixed",amount:"1"}},
  configuration:{__typename:"TokiActivityNonIntegrationCustomCase",rewards:[{configuration:{__typename:"TokiFixedReward",amount:"10",storeCreditId:"credit-default"}}]}}};
function officialActivityResponse(query:string,credits=[{id:"credit-default",name:"Points"},{id:"other",name:"Stars"}],nodes=[liveStyleActivity]) {
  const data=query.includes("HommioOwnedActivity") ? {activities:{nodes,pageInfo:{hasNextPage:false,endCursor:null}}} :
    query.includes("HommioActivity(") ? {activity:liveStyleActivity} : {loyaltySettings:{loyaltySettings:{storeCreditName:"Points"}},storeCredits:{list:credits}};
  return Response.json({data:{shop:{domain:shop},...data}});
}
it("confirms a previously attempted activity after Toki strips its separators and returns the explicit default credit",async()=>{
  const f=vi.fn(async(_url:RequestInfo|URL,init?:RequestInit)=>officialActivityResponse(JSON.parse(String(init?.body)).query));
  await expect(syncActivity(cfg,shop,liveStyleRule,null,true,f)).resolves.toBe("QA");
  expect(f.mock.calls.every(([,init])=>!String(init?.body).includes("mutation"))).toBe(true);
});
it("classifies an owned mapped Open card with stale settings without writing",async()=>{
  const f=vi.fn(async(_url:RequestInfo|URL,init?:RequestInit)=>officialActivityResponse(JSON.parse(String(init?.body)).query));
  await expect(syncActivity(cfg,shop,{...liveStyleRule,ruleKey:"open_card"},"QA",true,f)).rejects.toMatchObject({name:"TokiMappedSettingsMismatch"});
  expect(f.mock.calls.every(([,init])=>!String(init?.body).includes("mutation"))).toBe(true);
});
it("refuses verification for a different credit or ambiguous exact and normalized aliases",async()=>{
  const f=vi.fn(async(_url:RequestInfo|URL,init?:RequestInit)=>officialActivityResponse(JSON.parse(String(init?.body)).query,[{id:"other",name:"Points"}]));
  await expect(syncActivity(cfg,shop,liveStyleRule,"QA",true,f)).rejects.toThrow("Awaiting Toki confirmation");
  const ambiguous=vi.fn(async(_url:RequestInfo|URL,init?:RequestInit)=>officialActivityResponse(JSON.parse(String(init?.body)).query,undefined,[
    liveStyleActivity,{...liveStyleActivity,id:"legacy",configuration:{...liveStyleActivity.configuration,alias:liveStyleRule.alias}},
  ]));
  await expect(syncActivity(cfg,shop,liveStyleRule,null,true,ambiguous)).rejects.toThrow("multiple activities");
});
it("reports a missing create only after a complete same-store alias search, without writing",async()=>{
  const fetcher=vi.fn(async()=>officialActivityResponse("HommioOwnedActivity",undefined,[
    {...liveStyleActivity,id:"old-brand",configuration:{...liveStyleActivity.configuration,alias:"other-brand"}},
  ]));
  await expect(syncActivity(cfg,shop,liveStyleRule,null,true,fetcher)).rejects.toMatchObject({name:"TokiActivityMissingAfterWrite"});
  expect(fetcher).toHaveBeenCalledTimes(1);
  const failed=vi.fn(async()=>Response.json({data:{shop:{domain:shop},activities:{nodes:[],pageInfo:{hasNextPage:true,endCursor:null}}}}));
  await expect(syncActivity(cfg,shop,liveStyleRule,null,true,failed)).rejects.not.toMatchObject({name:"TokiActivityMissingAfterWrite"});
});
it("records definitive GraphQL validation rejection but keeps partial and server errors uncertain",async()=>{
  const {tokiManage}=await import('../../src/integrations/toki-program.js');
  const run=(response:unknown)=>tokiManage(cfg,shop,'mutation HommioWriteActivity { activityCreate { id } }',{},async()=>Response.json(response));
  const errors=[{extensions:{code:'BAD_USER_INPUT'},message:'private provider detail'}];
  await expect(run({data:null,errors})).rejects.toMatchObject({name:'TokiMutationRejected',code:'BAD_USER_INPUT'});
  await expect(run({data:{activityCreate:{id:'created'}},errors})).rejects.not.toMatchObject({name:'TokiMutationRejected'});
  await expect(run({data:null,errors:[{extensions:{code:'INTERNAL_SERVER_ERROR'}}]})).rejects.not.toMatchObject({name:'TokiMutationRejected'});
});
it("publishes and reads back a creation, an update and a paused custom activity",async()=>{
  let stored:any=null;
  const mutations:string[]=[];
  const f=vi.fn(async(_url:RequestInfo|URL,init?:RequestInit)=>{
    const {query,variables}=JSON.parse(String(init?.body));
    const response=(value:unknown)=>Response.json({data:value});
    if(query.includes("HommioOwnedActivity"))return response({shop:{domain:shop},activities:{nodes:stored?[stored]:[],pageInfo:{hasNextPage:false,endCursor:null}}});
    if(query.includes("HommioActivity("))return response({shop:{domain:shop},activity:stored});
    if(query.includes("HommioDefaultCredit"))return response({shop:{domain:shop},loyaltySettings:{loyaltySettings:{storeCreditName:"Points"}},storeCredits:{list:[{id:"default-credit",name:"Points"}]}});
    mutations.push(query);
    const form=variables.input.configuration;
    expect(form.configuration.nONINTEGRATIONCUSTOM.rewards[0].configuration.fixed.storeCreditId).toBe("default-credit");
    stored={id:"A",status:form.status,updatedAt:"time",configuration:{alias:form.alias,
      limits:{completionsLimit:{__typename:"TokiCompletionsLimitPerDay",amount:"2"}},
      configuration:{__typename:"TokiActivityNonIntegrationCustomCase",rewards:[{configuration:{
        __typename:"TokiFixedReward",amount:form.configuration.nONINTEGRATIONCUSTOM.rewards[0].configuration.fixed.amount}}]}}};
    return response({[query.includes("activityCreate")?"activityCreate":"activityUpdate"]:{id:"A"}});
  });
  expect(await syncActivity(cfg,shop,rule,null,false,f)).toBe("A");
  expect(await syncActivity(cfg,shop,rule,"A",true,f)).toBe("A");
  expect(await syncActivity(cfg,shop,{...rule,points:20},"A",false,f)).toBe("A");
  expect(await syncActivity(cfg,shop,{...rule,points:20,enabled:false},"A",false,f)).toBe("A");
  expect(mutations.map(x=>x.includes("activityCreate")?"create":"update")).toEqual(["create","update","update"]);
  expect(stored.status).toBe("draft");
});

it("checks only the mapped activity and reports drift without writing",async()=>{
  const {checkActivity}=await import("../../src/integrations/toki-activities.js");
  const fetcher=vi.fn().mockResolvedValueOnce(Response.json({data:{shop:{domain:shop},
    activity:{...liveStyleActivity,status:"draft"}}}));
  expect(await checkActivity(cfg,shop,liveStyleRule,"QA",fetcher)).toBe(false);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(JSON.parse(fetcher.mock.calls[0][1].body).query).not.toContain("mutation");
});
