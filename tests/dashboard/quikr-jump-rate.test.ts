import {expect,it} from "vitest";
import {buildSampleFacts,readDashboardFacts,type FactEvent} from "../../src/hommio/dashboard-facts.js";

const at="2026-12-18T12:00:00.000Z";
const event=(id:string,name:string,properties:Record<string,unknown>,sn="card"):FactEvent=>({id,name,channel:"dtc",sn,occurredAt:at,properties});
function metric(events:FactEvent[]) {
  return readDashboardFacts({channel:"dtc",from:"2026-12-01",to:"2026-12-31",facts:{...buildSampleFacts(1,new Date(at)),events}})
    .find(m=>m.key==="search_jump_rate");
}
it("counts searches with a validated result open once and includes tracked empty searches",()=>{
  const open={candidate_id:"candidate",search_id:"search"};
  expect(metric([
    event("search","quikr_search",{result_ids:["candidate"]}),event("none","quikr_search",{result_ids:[]}),
    event("old","quikr_search",{}),event("open","quikr_open",open),event("again","quikr_open",open),
    event("quick","quikr_open",{candidate_id:"candidate",entry:"shortcut"}),
    event("foreign","quikr_open",{...open,search_id:"none"},"other"),
    event("preview","quikr_search",{result_ids:[],environment:"preview"})
  ])).toMatchObject({display:"50%",fraction:{numerator:1,denominator:2}});
});
it("keeps untrackable history and shortcut-only periods unknown",()=>{
  expect(metric([event("old","quikr_search",{}),event("quick","quikr_open",{candidate_id:"A"})]))
    .toMatchObject({display:null,state:"unknown_coverage"});
});
