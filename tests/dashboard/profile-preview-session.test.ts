import type { IncomingMessage, ServerResponse } from "node:http";
import { expect, it, vi } from "vitest";

const fixtures = vi.hoisted(() => ({
  rpc: vi.fn(),
  selectSurveys: vi.fn(),
}));
vi.mock("../../src/clients/supabase.client.js", () => ({
  getSupabase: () => ({rpc: fixtures.rpc, from: () => ({select: () => ({
    eq: () => ({eq: () => ({in: fixtures.selectSurveys})}),
  })})}),
}));
vi.mock("../../src/api/tenant-context.js", () => ({
  requireCurrentCustomer: (req: IncomingMessage) => ({
    customer: {id:Number(req.headers["x-test-owner"]),product_line:"both"},
    authUser: {id:req.headers["x-test-actor"]},
  }),
}));

import { handleProfilePreview, profileInput, readProfileScene } from "../../src/api/profile-preview.js";

const surveyId = "5a62735a-e21f-4a39-9fd5-e7a49d3f91f3";
const excludedId = "477ed87a-2b43-4a95-aef3-7bea86cac7f6";

async function surveys(preview:string,owner=6,actor="brand-user",channel="dtc") {
  let status=0,body:unknown;
  const req={method:"GET",headers:{"x-test-owner":String(owner),"x-test-actor":actor}} as unknown as IncomingMessage;
  const res={setHeader:vi.fn(),writeHead:(value:number)=>{status=value;},end:(value:string)=>{body=JSON.parse(value);}} as unknown as ServerResponse;
  const url=new URL("https://preview.invalid/api/admin/profile-preview/section");
  url.search = new URLSearchParams({channel,preview,page:"surveys"}).toString();
  await handleProfilePreview(req,res,url);
  return {status,body};
}

it("binds audience-matched surveys to the temporary card owner, actor, channel and expiration",async()=>{
  vi.useFakeTimers();
  try{
    fixtures.rpc.mockResolvedValue({data:{
      at:new Date().toISOString(), published:{brand:"Test",channel:"dtc",banners:[],products:[],placements:[]},
      surveys:[{id:surveyId,reason:null},{id:excludedId,reason:"Audience conditions do not match"}],
    }});
    fixtures.selectSurveys.mockResolvedValue({data:[{
      id:surveyId,title:"Selected audience survey",points:5,hommio_survey_question:[
        {id:"q1",prompt:"How was it?",required:true,options:[],position:1,question_type:"rating",rating_scale:5},
      ],
    }]});
    const {session}=await readProfileScene(6,profileInput({channel:"dtc"}),"brand-user");
    expect(session).toMatch(/^PREVIEW-HUB-/);
    for(const request of [surveys(session,7),surveys(session,6,"another-user"),surveys(session,6,"brand-user","amazon"),
      surveys("PREVIEW-HUB-UNKNOWN")])expect((await request).status).toBe(404);
    expect(fixtures.selectSurveys).not.toHaveBeenCalled();
    expect(await surveys(session)).toMatchObject({status:200,body:{surveys:[{id:surveyId,questions:[{questionType:"rating",ratingScale:5}]}]}});
    expect(fixtures.selectSurveys).toHaveBeenCalledExactlyOnceWith("id",[surveyId]);
    vi.setSystemTime(Date.now()+300001);
    expect((await surveys(session)).status).toBe(404);
  } finally {
    vi.useRealTimers();
  }
});
