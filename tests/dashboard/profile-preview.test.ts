import {expect,it} from "vitest";
import {profileInput} from "../../src/api/profile-preview.js";

it("accepts a single simulated box and canonical facts without card identity",()=>{
  const facts = {recipe_interest:["Dinner"],household_size:["2"]};
  expect(profileInput({channel:"dtc",facts})).toMatchObject({channel:"dtc",facts,box:null});
  for(const payload of [{channel:"bad"},{channel:"dtc",sn:"real"},{channel:"dtc",customerId:999},
    {channel:"dtc",box:["a","b"]},{channel:"dtc",facts:{recipe_interest:"Dinner"}},{channel:"dtc",at:"not a date"}])
    expect(()=>profileInput(payload)).toThrow();
});

it("simulates verified empty Klaviyo membership without treating missing card facts as known",()=>{
  expect(profileInput({channel:"dtc",facts:{klaviyo_segment:[]}}).facts).toEqual({klaviyo_segment:[]});
  expect(()=>profileInput({channel:"amazon",facts:{klaviyo_segment:["retail"]}})).toThrow();
  expect(()=>profileInput({channel:"dtc",facts:{household_size:[]}})).toThrow();
});

it("allows one simulated prior card submission and rejects future or non-DTC history",()=>{
  const at="2026-12-05T12:00:00Z",previous={surveyId:"a1fb4cb8-e79a-4db7-a799-6577e6a0d212",at:"2026-12-04T12:00:00Z"};
  expect(profileInput({channel:"dtc",at,previous})).toMatchObject({previous});
  expect(()=>profileInput({channel:"amazon",at,previous})).toThrow();
  expect(()=>profileInput({channel:"dtc",at,previous:{...previous,at:"2026-12-06T12:00:00Z"}})).toThrow();
});
