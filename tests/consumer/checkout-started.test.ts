import { expect, it } from "vitest";
import { localCheckoutProperties } from "../../src/api/local-commerce-trace.js";

it("keeps checkout intent separate from payment and identity", () => {
  const props = { line_count:"2", unit_count:"3", paid:true, shopper:"unverified" };
  expect(localCheckoutProperties(props)).toEqual({entry:"cart",line_count:2,unit_count:3});
  for (const counts of [{line_count:"0",unit_count:"1"},{line_count:"2",unit_count:"1"},{line_count:"1",unit_count:"1.5"}])
    expect(localCheckoutProperties(counts)).toBeNull();
});
