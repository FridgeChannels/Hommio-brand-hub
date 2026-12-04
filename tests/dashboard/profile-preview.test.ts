import {expect,it} from "vitest";
import {profileInput} from "../../src/api/profile-preview.js";

it("accepts a single simulated box and canonical facts without card identity",()=>{
  const facts = {recipe_interest:["Dinner"],household_size:["2"]};
  expect(profileInput({channel:"dtc",facts})).toMatchObject({channel:"dtc",facts,box:null});
  for(const payload of [{channel:"bad"},{channel:"dtc",sn:"real"},{channel:"dtc",customerId:999},
    {channel:"dtc",box:["a","b"]},{channel:"dtc",facts:{recipe_interest:"Dinner"}},{channel:"dtc",at:"not a date"}])
    expect(()=>profileInput(payload)).toThrow();
});
