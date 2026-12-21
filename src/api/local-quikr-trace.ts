import { containsPrivateQuikrDetails } from "../hommio/quikr-interpret.js";

export function localQuikrTraceEnabled() {
  return process.env.HOMMIO_LOCAL_QUIKR_TRACE === "1" &&
    process.env.NODE_ENV === "development" && process.env.SUPABASE_URL === "http://127.0.0.1:58531";
}

export function isLocalTurnEvent(name: string) {
  return name === "quikr_turn_input" || name === "quikr_turn_reply";
}

const intents = ["products", "coupons", "subscription", "tracking", "support", "ambiguous"];
const intentDetails = new Set(['back', 'home', 'shopping', 'purchased', 'recipes', 'community', 'saved', 'history', 'earn', 'points', 'wallet', 'offers', 'connect', 'account', 'tasks', 'surveys', 'campaigns', 'website', 'products', 'savedProducts', 'preferences', 'directory', 'task', 'recipe', 'item', 'post', 'survey', 'campaign', 'product', 'coupon', 'comment', 'platform', 'search', 'choice', 'expiring', 'ingredients', 'listAdd', 'listCheck', 'listRemove', 'saveProduct', 'savePost', 'productOffers', 'productReviews', 'productRecipes', 'productAlternatives', 'subscription', 'tracking', 'support', 'capabilities', 'guide', 'clarify', 'none', 'fallback', 'coupons', 'ambiguous']);
const branches = ["language_gate", "intent_pending", "client_shortcut", "client_clarify", "server_search", "explicit_button"];
const actions = ["language_notice", "catalog", "empty_catalog", "offer_destination", "destination_unavailable", "clarify",
  "server_answer", "request_failed", "timed_out", "cancelled", "open_coupons"];

export function localTurnProperties(name: string, value: Record<string, unknown> | undefined, uuid: RegExp) {
  if (!value || typeof value.turn_id !== "string" || !uuid.test(value.turn_id)) return null;
  const props: Record<string, unknown> = { version:1, source:"quikr_client", turn_id:value.turn_id.toLowerCase() };
  if (typeof value.intentDetail === "string" && intentDetails.has(value.intentDetail)) props.intentDetail=value.intentDetail;
  if (name === "quikr_turn_reply" && (value.handler === "product_context" || value.handler === "hommio_guide")) props.handler=value.handler;
  if (name === "quikr_turn_input") {
    if (typeof value.input !== "string" || !["text","voice","button","audience_refresh"].includes(value.input) ||
        typeof value.branch !== "string" || !branches.includes(value.branch)) return null;
    props.input = value.input;
    props.branch = value.branch;
    if (typeof value.intent === "string" && intents.includes(value.intent)) props.intent = value.intent;
    if (typeof value.query === "string" && value.query.length <= 500)
      props.query = containsPrivateQuikrDetails(value.query) ? "[private details omitted]" : value.query;
  } else {
    if (typeof value.action !== "string" || !actions.includes(value.action)) return null;
    props.action = value.action;
    if (typeof value.answer === "string") {
      props.answer = containsPrivateQuikrDetails(value.answer) ? "[private details omitted]" : value.answer.slice(0,1000);
    }
    if (typeof value.result_count === "number" && Number.isSafeInteger(value.result_count) && value.result_count >= 0)
      props.result_count = value.result_count;
    if (Array.isArray(value.result_ids))
      props.result_ids = value.result_ids.slice(0,32).filter(id => typeof id === "string" && /^[\w:-]{1,100}$/.test(id));
    if (typeof value.search_id === "string" && uuid.test(value.search_id)) props.search_id = value.search_id;
  }
  return props;
}
