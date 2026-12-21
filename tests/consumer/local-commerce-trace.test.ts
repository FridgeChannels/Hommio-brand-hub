import assert from "node:assert/strict";
import test from "node:test";
import { cartChange, deliveredSlot, readSlot } from "../../src/api/local-commerce-trace.js";

const card = { sn:"TEST", customer_id:1, channel:"dtc" as const, brand:"Test", box_id:"test" };
test("delivered slot retains placement, position and version in the correct card scope", () => {
  const token=deliveredSlot(card,"vanilla","product_list",2,{title:"Vanilla"});
  assert.equal(readSlot(card, token)?.position,2);
  assert.equal(readSlot(card, token)?.placement,"product_list");
  assert.equal(readSlot({...card,customer_id:2},token),null);
  assert.equal(readSlot({...card,sn:"another"},token),null);
  assert.equal(readSlot(card,"invalid"),null);
});
test("quantity events distinguish add, edit and remove", () => {
  const uuid=/^[a-f0-9-]{36}$/i, id="90170000-0000-4000-8000-000000000001";
  const props={product_id:id,cart_id:id,sequence:"2",variant_id:"901711",quantity_before:"1",quantity_after:"2"};
  assert.equal(cartChange("cart_quantity_change",props,uuid)?.quantity_after,2);
  assert.equal(cartChange("cart_remove",props,uuid),null);
  assert.equal(cartChange("cart_quantity_change",{...props,quantity_after:"1"},uuid),null);
  assert.equal(cartChange("cart_add",{...props,quantity_after:"0"},uuid),null);
});

test("a delivered product binds its verified store and card route to its placement", () => {
  const route = { store_scope_id:"store-A", route_id:"route-A", route_version:"3", scope_epoch:"2" };
  const token=deliveredSlot(card,"vanilla","banner",1,{title:"Vanilla"},undefined,route);
  assert.deepEqual(readSlot(card,token)?.store,route);
});
