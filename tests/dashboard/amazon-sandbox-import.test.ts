import { it, expect, vi, afterEach } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { sandboxCatalog } from "../../src/services/amazon-sandbox-import.js";

const sample = { asin:"B07N4M94X4", title:"TV", brand:"SAMSUNG", product_types:["TELEVISION"], classifications:["QLED TVs"], image_url:null };
const credentials = { clientId:"client", clientSecret:"private", refreshToken:"token" };
const read = vi.fn(async () => sample);
function setup() {
  return sandboxCatalog(new DatabaseSync(":memory:"), read);
}
afterEach(()=>{vi.useRealTimers();read.mockReset();});
it("validates before connecting, imports once, updates and persists only private previews",async()=>{
  const store = setup();
  await store.connect("836:a", credentials);
  expect(store.status("836:a")).toMatchObject({connected:true,product:null});
  expect(await store.sync("836:a")).toBe("added");
  store.select("836:a","banner",true);
  store.select("836:a","quikr",true);
  read.mockResolvedValueOnce({...sample,title:"New TV"});
  expect(await store.sync("836:a")).toBe("updated");
  expect(store.status("836:a")).toMatchObject({product:{title:"New TV"},banner:true,quikr:true});
  expect(JSON.stringify(store.status("836:a"))).not.toContain("private");
  for (const scope of ["837:a","836:b"]) {
    expect(store.status(scope)).toMatchObject({connected:false,product:null});
    await expect(store.sync(scope)).rejects.toThrow();
    expect(()=>store.select(scope,"quikr",true)).toThrow();
  }
});
it("keeps the last good import, permits retry and expires credentials",async()=>{
  vi.useFakeTimers();
  const store=setup();
  read.mockRejectedValueOnce(Error("bad"));
  await expect(store.connect("a",credentials)).rejects.toThrow();
  expect(store.status("a").connected).toBe(false);
  await store.connect("a",credentials);
  await store.sync("a");
  read.mockRejectedValueOnce(Error("offline"));
  await expect(store.sync("a")).rejects.toThrow();
  expect(store.status("a").product).toMatchObject(sample);
  expect(await store.sync("a")).toBe("updated");
  vi.advanceTimersByTime(61*60*1000);
  await expect(store.sync("a")).rejects.toThrow();
  expect(store.status("a").connected).toBe(false);
  await store.connect("a",credentials);
  store.disconnect("a");
  expect(store.status("a")).toMatchObject({connected:false,product:sample});
});
