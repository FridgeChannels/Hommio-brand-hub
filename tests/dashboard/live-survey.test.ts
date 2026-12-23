import type { IncomingMessage, ServerResponse } from "node:http";
import { createClient } from "@supabase/supabase-js";
import { beforeEach, expect, it, vi } from "vitest";
import { handleAdminSurveysApi } from "../../src/api/admin-surveys.js";

const mocks = vi.hoisted(() => ({ identify: vi.fn(), db: vi.fn() }));
vi.mock("../../src/api/tenant-context.js", () => ({
  getRequestCustomerId: mocks.identify,
  assertRequestCanWriteConfig: vi.fn(),
}));
vi.mock("../../src/clients/supabase.client.js", () => ({ getSupabase: mocks.db }));

const path = "/api/admin/surveys";
const item = {
  id: "734edd8d-5529-4c44-bb8b-12dd464851de", customer_id: 824, channel: "dtc", title: "QA stored survey",
  starts_at: "2026-12-01T00:00:00Z", ends_at: "2026-12-31T23:59:59Z", points: 12, max_points: 24, repeat_days: 0,
  hommio_survey_question: [{ id: "q1", prompt: "Which bar?", required: true, position: 0, options: ["Almond", "Berry"] }],
  hommio_survey_response: [
    { question_id: "q1", sn: "QA-1", answer: "Almond", created_at: "2026-12-02T01:00:00Z", submission_id: "sub-1" },
    { question_id: "q1", sn: "QA-1", answer: "Berry", created_at: "2026-12-02T02:00:00Z", submission_id: "sub-2" },
    { question_id: "q1", sn: "QA-3", answer: "Almond", created_at: "2026-11-29T01:00:00Z", submission_id: "sub-3" },
    { question_id: "q1", sn: "sample-a", answer: "Almond", created_at: "2026-12-02T01:00:00Z", submission_id: "sub-4" },
  ],
};
const mixed = {
  ...item, id:"mixed-survey", title:"Mixed feedback",
  hommio_survey_question:[
    {id:"multi",prompt:"Which topics?",required:true,position:0,options:["Recipes","Offers"],question_type:"multiple_choice"},
    {id:"text",prompt:"What would you change?",required:false,position:1,options:[],question_type:"text_input"},
    {id:"rate",prompt:"How useful?",required:true,position:2,options:[],question_type:"rating",rating_scale:3},
  ],
  hommio_survey_response:[
    {question_id:"multi",sn:"QA-1",answer:null,selected_options:["Recipes","Offers"],created_at:"2026-12-02T02:00:00Z",submission_id:"sub-1"},
    {question_id:"rate",sn:"QA-1",answer:"3",created_at:"2026-12-02T02:00:00Z",submission_id:"sub-1"},
    {question_id:"multi",sn:"QA-2",answer:null,selected_options:["Offers"],created_at:"2026-12-02T02:00:00Z",submission_id:"sub-2"},
    {question_id:"text",sn:"QA-2",answer:"Better lids",created_at:"2026-12-02T02:00:00Z",submission_id:"sub-2"},
    {question_id:"rate",sn:"QA-2",answer:"1",created_at:"2026-12-02T02:00:00Z",submission_id:"sub-2"},
  ],
};
const rows = [
  item,
  { ...item, id: "different-brand", customer_id: 999, title: "Other brand" },
  { ...item, id: "amazon", channel: "amazon", title: "Amazon QA form", hommio_survey_response: [] },
  { ...item, id: "unscheduled", title: "Unscheduled QA form", starts_at: null, ends_at: null, hommio_survey_response: [] },
  { ...item, id: "historic-sample", title: "Sample survey", starts_at: null, ends_at: null, hommio_survey_response: [item.hommio_survey_response[3]] },
];
let hits: { table: string; method: string | undefined }[];
let extraAnswers: (typeof item.hommio_survey_response)[number][];
let includeMixed: boolean;
let legacySchema: boolean;
let requests: URL[];
let failHeaders: boolean;
beforeEach(() => {
  hits = [];
  requests = [];
  failHeaders = false;
  extraAnswers = [];
  includeMixed = false;
  legacySchema = false;
  mocks.identify.mockReset().mockResolvedValue(824);
  mocks.db.mockReturnValue(createClient("https://testing.supabase.co", "test", {
    global: { fetch: async (input, init) => {
      const url = new URL(String(input));
      requests.push(url);
      const table = url.pathname.split("/").at(-1) ?? "";
      hits.push({ table, method: init?.method });
      if (table === "hommio_admin_survey_headers") {
        const parameters = JSON.parse(String(init?.body));
        expect(parameters.p_customer).toBe(824);
        if(failHeaders)return Response.json({code:"57014",message:"statement timeout"},{status:500});
        return Response.json(parameters.p_id && parameters.p_id!==item.id?[]:[{id:item.id,title:item.title,channel:parameters.p_channel,questionCount:1,hasHistory:true,
          audience:[],questions:[],summary:{filled:1,questions:[]}}]);
      }
      const tenant = url.searchParams.get("customer_id");
      const records = includeMixed ? [...rows,mixed] : rows;
      if (table === "hommio_audience_rule" && tenant === "eq.824") return Response.json([
        { owner_id: item.id, kind: "dimension", dimension_key: "shopping_ingredient", value: "almond" },
      ]);
      if (table === "hommio_survey_response") {
        if (legacySchema && url.searchParams.get("select")?.includes("selected_options")) {
          return Response.json({code:"42703",message:"column hommio_survey_response.selected_options does not exist"}, {status:400});
        }
        const all = records.filter(row => url.searchParams.get("hommio_survey.customer_id") === `eq.${row.customer_id}` &&
          url.searchParams.get("hommio_survey.channel") === `eq.${row.channel}` && (!url.searchParams.has("survey_id") || url.searchParams.get("survey_id")===`eq.${row.id}`)).flatMap(row =>
          [...row.hommio_survey_response, ...(row.id === item.id ? extraAnswers : [])]
            .map(answer => ({ ...answer, survey_id: row.id })));
        const start = Number(url.searchParams.get("offset"));
        return Response.json(all.slice(start, start + Number(url.searchParams.get("limit"))));
      }
      if (table !== "hommio_survey") return Response.json({ message: "Unexpected table" }, { status: 404 });
      return Response.json(records.filter(row => tenant === `eq.${row.customer_id}` && url.searchParams.get("channel") === `eq.${row.channel}` &&
        (!url.searchParams.has("id") || url.searchParams.get("id")===`eq.${row.id}`)));
    } },
  }));
});

it("reads answer pages without silently dropping cards above the REST page limit", async () => {
  extraAnswers = Array.from({ length: 510 }, (_, index) => ({
    ...item.hommio_survey_response[1], sn: `QA-EXTRA-${index}`, submission_id: `extra-${index}`,
  }));
  const result = await request();
  expect(result.code).toBe(200);
  expect(result.body).toMatchObject({ surveys: [{ summary: {
    filled: 511, questions: [{ options: [{ answer: "Almond", count: 0 }, { answer: "Berry", count: 511 }] }],
  } }, { title: "Unscheduled QA form" }] });
  expect(hits.filter(hit => hit.table === "hommio_survey_response")).toHaveLength(2);
});

async function request(channel = "dtc", method = "GET", query = "") {
  let code = 0;
  let body: unknown;
  const setHeader = vi.fn();
  const res = { setHeader, writeHead(status: number) { code = status; }, end(text: string) { body = JSON.parse(text); } } as unknown as ServerResponse;
  await handleAdminSurveysApi({ method } as IncomingMessage, res, path,
    new URL(`http://localhost${path}?view=live&channel=${channel}&customer_id=999${query}`));
  return { code, body, setHeader };
}

it("uses the lightweight tenant-scoped list without requesting raw answers or question contents", async () => {
  const result = await request("dtc", "GET", "&scope=list");
  expect(result.code).toBe(200);
  expect(result.body).toMatchObject({surveys:[{title:item.title,questionCount:1,summary:{filled:1,questions:[]}}]});
  expect(hits).toEqual([{table:"hommio_admin_survey_headers",method:"POST"}]);
});

it("returns a traceable 503 for a failed survey header query without exposing the database error",async()=>{
  failHeaders=true;
  const warn=vi.spyOn(console,"warn").mockImplementation(()=>{});
  try{
    const result=await request("dtc","GET","&scope=list");
    expect(result.code).toBe(503);
    expect(result.body).toEqual({error:"Couldn’t load surveys. Try again."});
    expect(result.setHeader).toHaveBeenCalledWith("X-Request-ID",expect.any(String));
    expect(warn).toHaveBeenCalledWith("[admin-surveys] Read failed",expect.objectContaining({customerId:824,channel:"dtc",scope:"list",stage:"survey headers",code:"57014",elapsedMs:expect.any(Number)}));
  }finally{warn.mockRestore();}
});

it("scopes detailed questions, audience and answer pages to the requested survey",async()=>{
  const result=await request("dtc","GET","&id="+item.id);
  expect(result.code).toBe(200);
  expect(result.body).toMatchObject({surveys:[{id:item.id,hasHistory:true,questions:[{prompt:"Which bar?"}],summary:{filled:1}}]});
  expect(requests.find(url=>url.pathname.endsWith("/hommio_survey"))?.searchParams.get("id")).toBe("eq."+item.id);
  expect(requests.find(url=>url.pathname.endsWith("/hommio_survey_response"))?.searchParams.get("survey_id")).toBe("eq."+item.id);
  expect(requests.find(url=>url.pathname.endsWith("/hommio_audience_rule"))?.searchParams.get("owner_id")).toBe("eq."+item.id);
  expect((await request("dtc","GET","&id=invalid")).code).toBe(400);
});

it("reads only this brand/channel's actual surveys and counts the most recent in-period answer per card", async () => {
  const result = await request();
  expect(result.code).toBe(200);
  expect(result.body).toMatchObject({
    channel: "dtc",
    surveys: [{
      title: "QA stored survey", points: 12,
      audience: [{ kind: "dimension", dimensionKey: "shopping_ingredient", value: "almond" }],
      summary: { filled: 1, questions: [{ options: [{ answer: "Almond", count: 0 }, { answer: "Berry", count: 1 }] }] },
    }, { title: "Unscheduled QA form", startsAt: "", endsAt: "" }],
  });
  expect(result.setHeader).toHaveBeenCalledWith("Cache-Control", "private, no-store");
  expect((await request("amazon")).body).toMatchObject({ surveys: [{title:"Amazon QA form"}] });
  expect(hits.every(hit=>hit.method==="GET")).toBe(true);
});

it("refuses to create mock records or read data without a brand session", async () => {
  expect((await request("dtc", "PUT")).code).toBe(405);
  mocks.identify.mockRejectedValueOnce(new Error("No session"));
  expect((await request()).code).toBe(401);
  expect(hits).toEqual([]);
});

it("continues to read historic single-choice answers before the database migration", async () => {
  legacySchema = true;
  const result = await request();
  expect(result.code).toBe(200);
  expect(result.body).toMatchObject({ surveys: [{ summary: {
    filled: 1, questions: [{ options: [{ answer: "Almond", count: 0 }, { answer: "Berry", count: 1 }] }],
  } }, { title: "Unscheduled QA form" }] });
  expect(hits.filter(hit => hit.table === "hommio_survey_response")).toHaveLength(2);
});

it("reads typed questions and counts respondents, choices, anonymous text, and rating buckets", async () => {
  includeMixed = true;
  const result = await request();
  expect(result.code).toBe(200);
  const survey = (result.body as {surveys:{id:string}[]}).surveys.find(item=>item.id===mixed.id);
  expect(survey).toMatchObject({
    questions:[{questionType:"multiple_choice"},{questionType:"text_input"},{questionType:"rating",ratingScale:3}],
    summary:{filled:2,questions:[
      {answered:2,options:[{answer:"Recipes",count:1},{answer:"Offers",count:2}]},
      {answered:1,options:[{answer:"Better lids",count:1}]},
      {answered:2,average:2,options:[{answer:"1",count:1},{answer:"2",count:0},{answer:"3",count:1}]},
    ]},
  });
  expect(JSON.stringify(result.body)).not.toContain("QA-2");
});

it("exports revision-aware answers without merging repeat submissions or exposing shopper details", async () => {
  const Excel = await import("exceljs");
  const survey = {...mixed, id:item.id, revision:5,wording_history:[{revision:3,title:"Old title",questions:[
    {id:"multi",prompt:"Old prompt",options:["Recipes","Discounts"]}]}]};
  const rpc=vi.fn().mockResolvedValue({data:{survey,answers:[
    {question_id:"multi",sn:"CARD",survey_revision:null,selected_options:["Recipes","Discounts"],submission_id:"a",created_at:"2026-12-04T01:00:00Z"},
    {question_id:"multi",sn:"CARD",survey_revision:5,selected_options:["Offers"],submission_id:"b",created_at:"2026-12-06T01:00:00Z"},
    {question_id:"text",sn:"CARD",survey_revision:5,answer:"=2+2",submission_id:"b",created_at:"2026-12-06T01:00:00Z"},
    {question_id:"rate",sn:"CARD",survey_revision:5,answer:"3",submission_id:"b",created_at:"2026-12-06T01:00:00Z"},
  ]},error:null});
  mocks.db.mockReturnValue({rpc});
  let status=0;
  let buffer: Buffer;
  const res={setHeader:vi.fn(),writeHead(code:number){status=code;},end(data:Buffer){buffer=data;}} as unknown as ServerResponse;
  await handleAdminSurveysApi({method:"GET"} as IncomingMessage,res,path,new URL('http://localhost'+path+'?view=export&channel=dtc&id='+item.id));
  expect(status).toBe(200);
  expect(rpc).toHaveBeenCalledWith('hommio_survey_export',{p_customer:824,p_channel:'dtc',p_id:item.id});
  const book=new Excel.Workbook();
  await book.xlsx.load(buffer!);
  expect(book.worksheets.map(sheet=>sheet.name)).toEqual(["Overview","Summary","Responses"]);
  const detail=book.worksheets[2];
  expect(detail.rowCount).toBe(3);
  expect(book.worksheets[0].getCell("B6").value).toBe(1);
  expect(book.worksheets[0].getCell("B7").value).toBe(2);
  const summary=book.worksheets[1].getSheetValues();
  expect(summary).toContainEqual([undefined,"Legacy","Q1 · Old prompt","Discounts",1,1]);
  expect(summary).toContainEqual([undefined,"5","Q3 · How useful?","3",1,1,3]);
  expect(detail.getCell("E2").value).toBeNull();
  expect(detail.getCell("E3").type).toBe(Excel.ValueType.String);
  expect(detail.getRow(2).values).toContain("Recipes; Discounts");
  expect(detail.getRow(3).values).toContain("=2+2");
  expect(JSON.stringify(book.worksheets[1].getSheetValues())).toContain('Old prompt');
  expect(JSON.stringify(book.worksheets[0].getSheetValues())).not.toContain('shopper');
});

it("keeps earlier choices in the same results bucket across successive corrections", async()=>{
  const survey={...mixed,wording_history:[
    {revision:1,questions:[{id:"multi",options:["Food","Promo"]}]},
    {revision:4,questions:[{id:"multi",options:["Kitchen","Deals"]}]},
  ]};
  const answers=[["Food","Promo"],["Deals"],["Offers"]].map((selected_options,i)=>({
    survey_id:survey.id,question_id:"multi",sn:"QA-"+i,submission_id:"sub-"+i,created_at:"2026-12-02T02:00:00Z",
    survey_revision:[null,3,5][i],selected_options,answer:null,
  }));
  mocks.db.mockReturnValue(createClient("https://testing.supabase.co","test",{global:{fetch:async input=>{
    const table=new URL(String(input)).pathname.split("/").at(-1);
    return Response.json(table==="hommio_survey"?[survey]:table==="hommio_survey_response"?answers:[]);
  }}}));
  const result=await request();
  expect(result.body).toMatchObject({surveys:[{summary:{filled:3,questions:[
    {answered:3,options:[{answer:"Recipes",count:1},{answer:"Offers",count:3}]},{answered:0},{answered:0}
  ]}}]});
});
