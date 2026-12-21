import { expect,it,vi } from "vitest";
import { checkSources } from "../../src/klaviyo/check-sources.js";
it("verifies each source independently and does not certify an outage",async()=>{
 const record=vi.fn();
 const read=vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(null).mockResolvedValueOnce({title:"Vanilla"});
 const jobs=["a","b","c"].map(id=>({banner:id,customer:1,source:id,rev:2,started:"date"}));
 await checkSources(jobs,read,record);
 expect(record.mock.calls).toEqual([[jobs[1],null],[jobs[2],{title:"Vanilla"}]]);
});
it("reports a provider outage as unknown so other shops can take their turn",async()=>{
 const unknown=vi.fn().mockResolvedValue(undefined);
 const job={banner:"a",customer:1,source:"a",rev:2,started:"date"};
 await checkSources([job],vi.fn().mockRejectedValue(new Error("down")),vi.fn(),unknown);
 expect(unknown).toHaveBeenCalledWith(job);
});
