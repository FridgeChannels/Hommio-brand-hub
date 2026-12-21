import type { IncomingMessage, ServerResponse } from "node:http";
import type { CardContext } from "./registered-card.js";
import { cardSessionHash, currentTokiMember } from "./card-loyalty.js";
import { readCardKlaviyoSegments } from "./card-klaviyo.js";

export type PersonalNeeds = { toki_tier?: boolean; klaviyo_segment?: boolean };
export type PersonalAudience = Awaited<ReturnType<typeof personalAudience>>;

export async function personalAudience(req:IncomingMessage, card:Pick<CardContext,"sn"|"customer_id">,
  needs:PersonalNeeds, readLegacyMember=false, res?:ServerResponse) {
  const hash=cardSessionHash(req,card.sn);
  let expiresAt=Date.now()+300_000;
  const [identity,segments]=await Promise.all([
    hash&&(needs.toki_tier||readLegacyMember)?currentTokiMember(req,card).catch(()=>null):null,
    hash&&needs.klaviyo_segment?readCardKlaviyoSegments(req,card,until=>{expiresAt=Math.min(expiresAt,until)}).catch(()=>null):null,
  ]);
  const member=identity?.state==="member"?identity:null;
  const tierId=member?.member.tierId;
  const args={
    p_sn:card.sn,p_hash:hash,p_tier:member?.member.tier??null,p_shopper:member?.shopper??null,
    p_facts:{...(needs.toki_tier&&typeof tierId==="string"&&{toki_tier:[tierId]}),
      ...(segments!==null&&{klaviyo_segment:segments})},
  };
  if(hash && res) {
    const unknown = needs.klaviyo_segment && segments === null;
    // Unknown membership never authorizes an offer. Recheck the public fallback separately.
    if (unknown && !member) res.setHeader("X-Hommio-Audience-Recheck-Ms","30000");
    const maxAge = unknown ? (member ? 30_000 : 0) : Math.max(0,expiresAt-Date.now());
    res.setHeader("X-Hommio-Audience-Max-Age-Ms",String(maxAge));
  }
  return {args,identity};
}
