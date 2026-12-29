import type { Channel } from "../hommio/brand-console.js";
import { createHash } from "node:crypto";
import { destinationIssue } from "./purchase-destination.js";
import { outboundPolicy, publicUrl } from "./card-outbound.js";
import { quikrDeliveryUrl } from "./card-quikr-shortcuts.js";

type Destination = { id?: unknown; url?: unknown; destinationType?: unknown; productId?: unknown; imageUrl?: unknown };
export type RepurchaseFacts = {
  channel?: Channel;
  amazonOffers?: Record<string,boolean>;
  shop: string | null;
  connected: boolean | null;
  customerSignIn?: { status: import("../services/customer-sign-in.js").SignInStatus; verifiedAt: string | null };
  klaviyo: keyof typeof klaviyoChecks;
  synced: boolean | null;
  storefront?: {domain?: string; origin?: string} | null;
  tag?: string | null;
  brand?: string;
  home: {products: readonly Destination[]; banners: readonly Destination[]} | null;
  links: readonly string[] | null;
  boxes: readonly string[] | null;
};

export const klaviyoChecks = {
  connected: {status:"Connected",complete:true},
  disconnected: {status:"Not connected",complete:false},
  refresh_required: {status:"Refresh needed",complete:false},
  unknown: {status:"Could not verify",complete:false},
};

export function customerAccountTask(connected: boolean, login: RepurchaseFacts["customerSignIn"]) {
  const signIn = !connected ? "Connect Shopify first" : login?.status ?? "Not configured";
  return {
    group:"store", id:"customer-account", label:"Shopify · Customer Account API",
    detail:"Let cardholders sign in to your store to access their accounts, membership benefits and rewards.",
    complete:signIn==="Verified", status:signIn, verifiedAt:signIn==="Verified" ? login?.verifiedAt : null,
    action:signIn==="Verified" ? "Review" : signIn==="Verification required" ? "Test sign-in" : "Set up",
    destination:"/brand/settings/integrations/shopify?section=customer-account",
  };
}

export function repurchaseReadiness(facts: RepurchaseFacts) {
  const { channel="dtc", shop, connected, synced, home, storefront, links, boxes } = facts;
  const amazon = channel === "amazon";
  const url = publicUrl(storefront?.origin);
  const origin = url && shop && storefront?.domain?.toLowerCase() === shop ? new URL(url).origin : null;
  const brand = facts.brand?.trim();
  const resolve = outboundPolicy(amazon ? {
    amazonTag:facts.tag, amazonOffers:new Map(Object.entries(facts.amazonOffers ?? {})),
  } : {shopOrigins:[origin, shop && "https://" + shop], dtcTag:facts.tag});
  const products = home?.products ?? [];
  const banners = home?.banners.filter(b => b.destinationType === "product" || b.destinationType === "activity" || b.url) ?? [];
  const issue = [...products, ...banners].map(item => resolve.inspect(item.url).linkIssue).find(Boolean);
  const serviceIssue = links?.map(link => resolve.inspect(quikrDeliveryUrl(link), amazon ? "amazon_quikr" : undefined).linkIssue).find(Boolean);
  const revision = createHash("sha256").update(JSON.stringify([channel, shop, origin, facts.tag, brand,
    products.map(p=>[p.id,p.url]),home?.banners.map(b=>[b.imageUrl,b.productId,b.url]),links,boxes])).digest("hex");
  const check = (group:"store"|"experience", id:string, label:string, complete:boolean, detail:string, destination:string) =>
    ({group,id,label,complete,detail,destination,status:complete?"Ready":"Needs attention"});
  const shopify = "/brand/settings/integrations/shopify";
  const preview = "/brand/settings/preview";
  const batches = "/brand/magnets/batches";
  const tasks = [
    ...amazon ? [check("store","shopify","Amazon connection",connected===true,
      connected ? "Amazon seller account connected." : "Connect your Amazon seller account.", "/brand/settings/integrations/amazon")] : [
    check("store","shopify","Shopify connection",connected===true && !!shop, connected && shop ? shop :
      connected===null ? "Could not check Shopify. Retry the check." : "Connect your Shopify store.", shopify),
    check("store","domain","Store domain",!!origin, origin ? new URL(origin).hostname :
      "HOMMIO could not verify the primary domain for this store. Connect Shopify or retry automatic setup.", shopify),
    customerAccountTask(!!connected && !!shop, facts.customerSignIn),
    ],
    check("store","products","Product sync",synced===true,synced ? "Active products synced." :
      synced===null ? "Could not verify the catalog. Retry the check." : amazon ? "Sync your Amazon catalog." : "Sync your Shopify catalog.", "/brand/resources/products"),
    check("store","brand","Brand identity",!!brand,brand || "Set the name customers see on the card.", "/brand/settings/identity"),
    ...amazon ? [] : [{
      group:"store", id:"klaviyo", label:"Klaviyo connection",
      detail:"Hommio uses this connection to sync your Klaviyo settings and apply your audience segments. Sending customer activity back to Klaviyo also requires write access.",
      destination:"/brand/settings/integrations/klaviyo",
      ...klaviyoChecks[facts.klaviyo],
      action:facts.klaviyo==="disconnected" ? "Connect" : "Review",
    }],
    check("experience","home","Consumer home",!!products.length,home ? products.length ? products.length+" products on the home page." :
      amazon ? "Select available products." : "Choose a collection with available products." : "Could not verify the published home page. Retry the check.", amazon ? "/brand/settings/amazon-for-you" : "/brand/settings/for-you"),
    check("experience","destinations","Purchase links",!!products.length && !issue,issue ? destinationIssue(issue) :
      products.length ? "Product and Banner links pass the card checks." : "Add products to check purchase links.", preview),
    check("experience","services","Service links",!!links && !serviceIssue, links===null ? "Could not check Quikr links. Retry the check." :
      serviceIssue ? destinationIssue(serviceIssue) : links.length ? "Configured links pass the card checks." : "No service links configured. Optional.", "/brand/resources/quikr"),
  ];
  // Guests can open purchase links independently of sign-in and Klaviyo.
  const experienceReady = tasks.every(t=>t.id==="klaviyo" || t.id==="customer-account" || t.complete);
  const registered = !!boxes?.length;
  tasks.push(
    check("experience","batch","Registered cards",registered,registered ? "Cards registered in "+boxes!.length+" batches." :
      boxes ? "HOMMIO needs to register the cards in your order." : "Could not verify registered cards. Retry the check.",batches),
  );
  const next = tasks.find(t=>!t.complete);
  const complete = !next;
  return { channel, tasks, revision, experienceReady, complete, next,
    core:{completed:tasks.filter(t=>t.complete).length,total:tasks.length,complete} };
}
