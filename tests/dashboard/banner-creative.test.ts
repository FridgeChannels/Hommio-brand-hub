import sharp from "sharp";
import { afterEach, expect, it, vi } from "vitest";
import { composeBannerCreative, normalizeCreativeUpload, prepareCampaignBanner } from "../../src/services/campaign-banner.service.js";

afterEach(() => vi.unstubAllGlobals());

it("requires a 3:4 portrait crop and stores the confirmed image at 960 by 1280", async () => {
  const square = await sharp({ create: { width: 400, height: 400, channels: 3, background: "#c46443" } }).png().toBuffer();
  const landscape = await sharp(square).resize(1200, 675).jpeg().toBuffer();
  const approved = await sharp(square).resize(600, 800).jpeg().toBuffer();
  await expect(normalizeCreativeUpload(approved)).resolves.toBeInstanceOf(Buffer);
  await expect(normalizeCreativeUpload(square)).rejects.toThrow(/3:4/);
  await expect(normalizeCreativeUpload(landscape)).rejects.toThrow(/3:4/);
  expect(await sharp(await normalizeCreativeUpload(approved)).metadata()).toMatchObject({ width: 960, height: 1280 });
});

it("uses the original product pixels over the generated background", async () => {
  const background = await sharp({ create: { width: 1536, height: 1024, channels: 3, background: "#101010" } }).png().toBuffer();
  const product = await sharp({ create: { width: 450, height: 500, channels: 3, background: "#ff0000" } }).png().toBuffer();
  const creative = await composeBannerCreative(background, product);
  expect(await sharp(creative).metadata()).toMatchObject({ width: 1200, height: 675 });
  const pixel = await sharp(creative).extract({ left: 600, top: 337, width: 1, height: 1 }).removeAlpha().raw().toBuffer();
  expect([...pixel]).toEqual([255, 0, 0]);
});

const assets = vi.hoisted(() => ({
  product: vi.fn(),
  brand: vi.fn(),
  upload: vi.fn(),
}));
vi.mock("../../src/brand-collect/lib/storage.js", () => ({ uploadImage: assets.upload }));
vi.mock("../../src/clients/supabase.client.js", () => ({
  getSupabase: () => ({ from: assets.product }),
}));
vi.mock("../../src/brand-collect/lib/magnetBrandParam.js", () => ({
  getCurrentBrandConfig: assets.brand,
}));

it("uses scoped catalog details and brand assets to generate a product creative", async () => {
  const query = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), or: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({data:{
      title:"Vanilla Bar",image_url:"https://cdn.shopify.com/fixture.png",
      quikr_details:["Catalog description"],vendor:"Vendor",brand:null,
    },error:null}),
  };
  assets.product.mockReturnValue(query);
  assets.brand.mockResolvedValue({
    brandName:"Fixture brand", brandLogo:"https://cdn.shopify.com/logo.png", primaryColor:"#112233",
  });
  const photo = await sharp({create:{width:320,height:240,channels:3,background:"#ff0000"}}).png().toBuffer();
  const logo = await sharp({create:{width:80,height:40,channels:3,background:"#328000"}}).png().toBuffer();
  const background = await sharp({create:{width:1536,height:1024,channels:3,background:"#101010"}}).png().toBuffer();
  const generation = vi.fn();
  vi.stubEnv("OPENAI_API_KEY", "test-credential");
  vi.stubGlobal("fetch", vi.fn(async (url: URL | string, options: RequestInit) => {
    if (String(url).endsWith("/fixture.png")) return new Response(new Uint8Array(photo), {headers:{"Content-Type":"image/png"}});
    if (String(url).endsWith("/logo.png")) return new Response(new Uint8Array(logo), {headers:{"Content-Type":"image/png"}});
    expect(String(url)).toBe("https://api.openai.com/v1/images/generations");
    generation(JSON.parse(String(options.body)));
    return Response.json({data:[{b64_json:background.toString("base64")}]});
  }));
  try {
    const { generateProductCreative } = await import("../../src/services/campaign-banner.service.js");
    const result = await generateProductCreative("selected-product", "dtc", 824);
    expect(query.eq.mock.calls).toEqual([["customer_id",824],["channel","dtc"],["id","selected-product"]]);
    expect(generation).toHaveBeenCalledWith(expect.objectContaining({
      prompt: expect.stringMatching(/Vanilla Bar.*Catalog description.*Fixture brand.*#112233/),
    }));
    expect(assets.product).toHaveBeenCalledExactlyOnceWith("hommio_product");
    expect(result.alt).toBe("Vanilla Bar");
    const png = Buffer.from(result.imageUrl.split(",")[1],"base64");
    expect(await sharp(png).metadata()).toMatchObject({width:1200,height:675});
    const logoPixel = await sharp(png).extract({left:40,top:34,width:1,height:1}).removeAlpha().raw().toBuffer();
    expect([...logoPixel]).toEqual([50,128,0]);
  } finally {
    vi.unstubAllEnvs();
  }
});

it("derives the editor thumbnail from the confirmed artwork", async () => {
  const { editorThumbnail } = await import("../../src/services/campaign-banner.service.js");
  const png = await sharp({create:{width:1200,height:675,channels:3,background:"#008040"}}).png().toBuffer();
  const url = await editorThumbnail(png);
  expect(url).toMatch(/^data:image\/webp;base64,/);
  const thumbnail = Buffer.from(url.split(",")[1], "base64");
  expect(await sharp(thumbnail).metadata()).toMatchObject({width:320,height:180});
});

it.each([
  { name: "a small matching border", background: "#246e82", foreground: "#b43944", expected: "#246e82" },
  { name: "background exposed in three corners", background: "#246e82", foreground: "#b43944", expected: "#246e82" },
  { name: "a transparent border", background: "transparent", foreground: "#b43944", expected: null },
  { name: "multiple edge colors with equal support", background: "#246e82", foreground: "#b43944", expected: "#246e82" },
  { name: "multiple edge colors with stronger support at the bottom", background: "#246e82", foreground: "#b43944", expected: "#287438" },
])("returns the background for $name on a confirmed upload", async ({ name, background, foreground, expected }) => {
  const center = await sharp({create:{width:920,height:1240,channels:3,background:foreground}}).png().toBuffer();
  const spots = await sharp({create:{width:30,height:30,channels:3,background:foreground}}).png().toBuffer();
  const middle = await sharp({create:{width:960,height:400,channels:3,background:foreground}}).png().toBuffer();
  const bottom = await sharp({create:{width:960,height:440,channels:3,background:"#287438"}}).png().toBuffer();
  const image = await sharp({create:{width:960,height:1280,channels:4,background}})
    .composite([{input:center,gravity:"centre"}, ...(name.startsWith("multiple edge colors") ? [
      { input:middle, left:0, top:440 }, { input:bottom, left:0, top:840 },
    ] : []), ...(name === "multiple edge colors with stronger support at the bottom" ? [
      { input:spots, left:465, top:0 },
    ] : []), ...(name === "background exposed in three corners" ? [
      { input:spots, left:0, top:0 }, { input:spots, left:465, top:0 }, { input:spots, left:465, top:1250 },
      { input:spots, left:0, top:625 }, { input:spots, left:930, top:625 },
    ] : [])]).png().toBuffer();
  const insert = vi.fn().mockResolvedValue({ error:null });
  assets.product.mockReturnValue({ insert });
  assets.upload.mockResolvedValue("https://example.test/confirmed-banner.png");
  const confirmed = await prepareCampaignBanner({source:"creative-upload",image:`data:image/png;base64,${image.toString("base64")}`},"dtc",824);
  expect(confirmed).toMatchObject({ imageUrl:"https://example.test/confirmed-banner.png", background:expected });
  expect(insert).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({customer_id:824,channel:"dtc"}));
});

it("composes the AI draft portrait at the size accepted by F14 without cropping the finished composition",async()=>{
  const background=await sharp({create:{width:1024,height:1536,channels:3,background:"#101010"}}).png().toBuffer();
  const product=await sharp({create:{width:600,height:500,channels:3,background:"#fa0000"}}).png().toBuffer();
  const output=await composeBannerCreative(background,product,null,true);
  await expect(normalizeCreativeUpload(output)).resolves.toBeInstanceOf(Buffer);
});
