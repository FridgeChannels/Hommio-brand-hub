import { describe, expect, it } from "vitest";
import { orderObservation } from "../../src/services/shopify-order-observation.js";

import { orderAmounts } from "../../src/services/shopify-order-amounts.js";

describe("verified order projection", () => {
  const source={id:"74001703",updated_at:"2026-12-18T03:01:08.123456Z",financial_status:"paid",
    customer:{id:"887",email:"unused"},email:"unused",currency:"USD",total_price:"25.00",cancelled_at:null,
    line_items:[{id:"23",product_id:"45",variant_id:"67",quantity:2,shipping_address:"unused"}]};
  it("keeps source precision, business IDs and quantities without a rewards token or contact fields",()=>{
    expect(orderObservation(source)).toEqual({orderId:"74001703",sourceAt:source.updated_at,customerId:"887",status:"paid",
      cancelled:false,lines:[{id:"23",product:"45",variant:"67",quantity:2}]});
  });
  it("preserves guest orders, missing line coverage and unknown status",()=>{
    expect(orderObservation({...source,customer:undefined,line_items:undefined,financial_status:"unrecognized",cancelled_at:undefined})).toMatchObject({
      customerId:null,lines:null,status:"unknown",cancelled:null});
  });
  it("does not alias identifiers or treat invalid or duplicate lines as complete",()=>{
    expect(orderObservation({...source,id:Number.MAX_SAFE_INTEGER+1})).toBeNull();
    expect(orderObservation({...source,updated_at:"12/1/2020"})).toBeNull();
    expect(orderObservation({...source,line_items:[source.line_items[0],source.line_items[0]]})?.lines).toBeNull();
  });
});

it("keeps refund transactions and merchandise lines independent and minimizes fields",()=>{
 const order={id:731,updated_at:"2026-12-18T06:00:00Z",currency:"USD",total_price:"35.50",refunds:[
  {id:84,order_id:731,note:"omit",transactions:[{id:91,order_id:731,kind:"refund",status:"success",amount:"8.25",currency:"USD",receipt:{secret:"omit"}}],
   refund_line_items:[{line_item_id:51,quantity:1,location_id:77}]}]};
 expect(orderAmounts(order)).toEqual({total:{amount:"35.50",currency:"USD"},transactions:[
  {refund:"84",id:"91",status:"success",amount:"8.25",currency:"USD"}],refundLines:[{refund:"84",line:"51",quantity:1}]});
 expect(orderAmounts({...order,refunds:[{...order.refunds[0],transactions:undefined}]})?.transactions).toBeNull();
 expect(orderAmounts({...order,refunds:[order.refunds[0],order.refunds[0]]})?.refundLines).toBeNull();
});

it("reads shop currency independently from presentment currency and rejects malformed refund evidence",()=>{
 const order={id:99,total_price_set:{shop_money:{amount:"90.012300",currency_code:"KWD"},presentment_money:{amount:"299.99",currency_code:"USD"}}};
 expect(orderAmounts(order)?.total).toEqual({amount:"90.0123",currency:"KWD"});
 expect(orderAmounts({...order,total_price_set:{shop_money:{amount:"-1",currency_code:"KWD"}}})?.total).toBeNull();
 expect(orderAmounts({...order,refunds:[{id:55,order_id:98,transactions:[],refund_line_items:[]}]})?.transactions).toBeNull();
 expect(orderAmounts({id:99})).toBeNull();
});
