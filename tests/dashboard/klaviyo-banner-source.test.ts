import { expect, it } from "vitest";
import { bannerContent, campaignAudience } from "../../src/klaviyo/banner-source.js";

it("reads only the actual heading, copy and HTTPS action of the chosen email", () => {
  expect(bannerContent('<h1>Cozy &amp; bright</h1><p>Shop the collection.</p><p><a href="https://shop.hommio.ai/">Explore</a></p>')).toEqual({
    title:"Cozy & bright", detail:"Shop the collection.", ctaLabel:"Explore", url:"https://shop.hommio.ai/"
  });
});
it("refuses ambiguous or missing actions instead of inventing a destination", () => {
  for (const html of ['<h1>Test</h1>', '<h1>Test</h1><a href="http://shop.hommio.ai">Buy</a>',
    '<h1>Test</h1><a href="https://a.example">A</a><a href="https://b.example">B</a>']) expect(() => bannerContent(html)).toThrow();
});
it("keeps both include and exclude and refuses an incomplete source", () => {
  expect(campaignAudience({ included:["routine"], excluded:["cozy"] })).toEqual({ included:["routine"], excluded:["cozy"] });
  for(const raw of [{included:["routine"]},{included:[],excluded:[]},{included:["routine"],excluded:[null]}])
    expect(() => campaignAudience(raw)).toThrow();
});
