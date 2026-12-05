import sharp from "sharp";
import { afterEach, expect, it, vi } from "vitest";
import { composeBannerCreative, normalizeCreativeUpload } from "../../src/services/campaign-banner.service.js";

afterEach(() => vi.unstubAllGlobals());

it("requires a crop for a non-16:9 asset and stores the confirmed landscape image", async () => {
  const square = await sharp({ create: { width: 400, height: 400, channels: 3, background: "#c46443" } }).png().toBuffer();
  await expect(normalizeCreativeUpload(square)).rejects.toThrow(/16:9/);
  const approved = await sharp(square).resize(1200, 675).jpeg().toBuffer();
  expect(await sharp(await normalizeCreativeUpload(approved)).metadata()).toMatchObject({ width: 1200, height: 675 });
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
}));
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
