import {it,expect} from "vitest";
import {canMeasure,checkAnswers,eligibleCard} from "../../src/api/amazon-feedback.js";

it("requires an Amazon box and excludes preview cards",()=>{
 const card={sn:"ABC123",box_id:"box",channel:"amazon"};
 expect(eligibleCard(card)).toBe(true);
 for(const override of [{channel:"dtc"},{box_id:null},{sn:"QTEST-123"},{sn:"sample-123"},{sn:"PREVIEW-123"}])
   expect(eligibleCard({...card,...override})).toBe(false);
});
it("checks the exact product placement",()=>{
 const home={products:[{id:"a"}],banners:[{destinationType:"product",productId:"b"},{destinationType:"activity",productId:"c"}]};
 expect(canMeasure(home,"a","product_list")).toBe(true);
 expect(canMeasure(home,"b","banner")).toBe(true);
 expect(canMeasure(home,"b","product_list")).toBe(false);
 expect(canMeasure(home,"c","banner")).toBe(false);
 expect(canMeasure(home,"a","bad")).toBe(false);
});
it("validates required, unknown and repeated answers",()=>{
 const form=[{id:"q",prompt:"Choose",options:["Yes"],required:true}];
 const answer={questionId:"q",option:"Yes"};
 expect(checkAnswers(form,[answer])).toEqual([answer]);
 for(const invalid of [[],[answer,answer],[{...answer,option:"No"}],[{...answer,questionId:"x"}]])
   expect(()=>checkAnswers(form,invalid)).toThrow();
});
