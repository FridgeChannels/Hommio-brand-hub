import { expect, it } from "vitest";
import { outboundResolver } from "../../src/api/card-outbound.js";

it("replaces stale UTM on the verified brand store and preserves variant, discount and fragment", () => {
  const resolve = outboundResolver({
    dtcTag: "utm_source=brand-a&utm_campaign=cards&irrelevant=secret",
    shopOrigins: ["https://brand-a.example"],
  });
  expect(resolve("https://brand-a.example/products/bar?variant=12&discount=SAVE&UTM_Source=other&utm_content=stale#details"))
    .toBe("https://brand-a.example/products/bar?variant=12&discount=SAVE&utm_source=brand-a&utm_campaign=cards#details");
  expect(resolve("https://brand-b.example/products/bar?discount=SAVE")).toBeNull();
  expect(resolve("https://brand-a.example/discount/SAVE?redirect=https://brand-b.example")).toBeNull();
  expect(resolve("https://brand-a.example/discount/SAVE?redirect=%2Fproducts%2Fbar"))
    .toBe("https://brand-a.example/discount/SAVE?redirect=%2Fproducts%2Fbar&utm_source=brand-a&utm_campaign=cards");
});
it("requires actual Amazon Ads configuration and keeps the destination ASIN and options", () => {
  const url = "https://www.amazon.com/dp/B012345678?th=1&tag=affiliate-20&maas=other#reviews";
  expect(outboundResolver({ amazonTag: "tag=affiliate-20" })(url)).toBeNull();
  const resolve = outboundResolver({
    amazonTag: "https://www.amazon.com/dp/B987654321?maas=maas_adg_valid&ref_=aa_maas&tag=maas&aa_campaignid=123&th=0",
  });
  expect(resolve(url)).toBe("https://www.amazon.com/dp/B012345678?th=1&maas=maas_adg_valid&ref_=aa_maas&tag=maas&aa_campaignid=123#reviews");
  expect(resolve("https://www.amazon.co.uk/dp/B012345678")).toBeNull();
  expect(resolve("https://amzn.to/short")).toBeNull();
});

it("uses only the saved seller destination for synchronized offers and adds same-market attribution", () => {
  const available = "https://www.amazon.com/dp/B012345678?smid=SELLER824";
  const archived = "https://www.amazon.com/dp/B087654321?smid=SELLER824";
  const amazonOffers = new Map([[available, true], [archived, false]]);
  expect(outboundResolver({ amazonOffers })(available)).toBe(available);
  expect(outboundResolver({ amazonOffers })(available.replace("SELLER824", "ANOTHER"))).toBeNull();
  const resolve = outboundResolver({
    amazonOffers,
    amazonTag: "https://amazon.com/dp/B012345678?maas=maas_adg_paid&tag=maas&smid=ANOTHER",
  });
  expect(resolve(available)).toBe(available + "&maas=maas_adg_paid&tag=maas");
  expect(resolve(archived)).toBeNull();
  expect(outboundResolver({ amazonOffers, amazonTag: "https://www.amazon.ca/dp/B012345678?maas=maas_adg_ca" })(available))
    .toBe(available);
});
it("blocks missing, sample, or deceptive links and only permits direct social originals", () => {
  const resolve = outboundResolver({ dtcTag: "utm_source=hommio", shopOrigins: ["https://brand-a.example"] });
  expect(resolve("https://brand-a.example")).toBeNull();
  expect(resolve("https://brand-a.example@www.instagram.com/user/", "instagram")).toBeNull();
  expect(resolve("https://www.instagram.com.evil.test/p/1", "instagram")).toBeNull();
  expect(resolve("https://www.instagram.com/p/real?utm_source=unrelated", "instagram"))
    .toBe("https://www.instagram.com/p/real");
});

it("uses attribution for the target platform without copying tags between brand policies", () => {
  const brandA = outboundResolver({
    dtcTag: "utm_source=A",
    amazonTag: "https://amazon.com/dp/B012345678?maas=maas_adg_alpha&tag=maas",
    shopOrigins: ["https://brand-a.example"],
  });
  const brandB = outboundResolver({ dtcTag: "utm_source=B", shopOrigins: ["https://brand-b.example"] });
  const product = "https://brand-b.example/products/item?utm_source=A";
  const review = "https://www.amazon.com/gp/customer-reviews/R123?tag=affiliate";
  expect(brandA(product)).toBeNull();
  expect(brandB(product)).toBe("https://brand-b.example/products/item?utm_source=B");
  expect(brandA(review, "amazon_review")).toBe("https://www.amazon.com/gp/customer-reviews/R123?maas=maas_adg_alpha&tag=maas");
  expect(brandB(review, "amazon_review")).toBeNull();
});

it("allows only public Amazon service pages in Quikr without sales attribution", () => {
  const resolve=outboundResolver({});
  for (const path of ["/gp/your-account/order-history", "/hz/contact-us", "/gp/subscribe-and-save/manager/viewsubscriptions.html"]) {
    const url="https://www.amazon.com"+path;
    expect(resolve(url,"amazon_quikr")).toBe(url);
    expect(resolve(url)).toBeNull();
    expect(resolve(url+"?orderId=private","amazon_quikr")).toBeNull();
    expect(resolve("https://amazon.com.example.org"+path,"amazon_quikr")).toBeNull();
  }
});
