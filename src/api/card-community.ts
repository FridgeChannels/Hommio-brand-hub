import { randomUUID } from "node:crypto";
import { localCommerceEnabled } from "./local-commerce-trace.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { getSupabase } from "../clients/supabase.client.js";
import { errorJson, json } from "./http.js";
import { cardPagePresentation, publicUrl } from "./card-outbound.js";
import type { CardContext } from "./registered-card.js";
import type { ForYouPresentation } from "./for-you-data.js";

interface CommunityRow {
  id: string;
  title: string | null;
  body: string;
  author: string | null;
  author_display_name?: string | null;
  author_avatar_url?: string | null;
  source: string;
  source_url: string | null;
  image_url: string | null;
  posted_at: string | null;
  rating: number | null;
  topics: string[];
  saved: boolean;
  product_id: string | null;
  product_title: string | null;
  product_price: string | null;
  product_image: string | null;
  product_url: string | null;
}

export interface CardCommunityRead {
  card: CardContext;
  feed?: { posts: CommunityRow[] } | null;
  presentation?: ForYouPresentation;
}

export async function serveCardCommunity(
  req: IncomingMessage,
  res: ServerResponse,
  card: CardContext,
  payload: unknown,
  loaded?: CardCommunityRead,
) {
  const db = getSupabase();
  if (req.method === "POST") {
    const body = payload as { postId?: unknown; saved?: unknown; operationId?: unknown } | null;
    if (
      typeof body?.postId !== "string" ||
      !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(body.postId) ||
      typeof body.saved !== "boolean"
    ) {
      errorJson(res, 400, "Choose a post and a saved state.");
      return;
    }
    if (localCommerceEnabled(card)) {
      const operation = body.operationId === undefined ? randomUUID() : body.operationId;
      if (typeof operation !== "string" || !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(operation)) {
        errorJson(res, 400, "Invalid bookmark operation.");
        return;
      }
      const outcome = await db.rpc("hommio_demo_community_save", {
        p_sn: card.sn, p_post: body.postId, p_saved: body.saved, p_operation: operation,
      });
      if (!outcome.error) {
        if (!outcome.data) errorJson(res, 404, "This post is unavailable.");
        else if (outcome.data.conflict) errorJson(res, 409, "This bookmark operation has already been used.");
        else json(res, 200, {postId:body.postId,saved:outcome.data.saved,...(outcome.data.eventId && {eventId:outcome.data.eventId})});
        return;
      }
      if (outcome.error.code !== "PGRST202" && outcome.error.code !== "42883") throw outcome.error;
    }
    const { data, error } = await db.rpc("hommio_set_community_save", {
      p_sn: card.sn,
      p_post: body.postId,
      p_saved: body.saved,
    });
    if (error) throw error;
    if (data === null) errorJson(res, 404, "This post is unavailable.");
    else json(res, 200, { postId: body.postId, saved: data });
    return;
  }
  const [{ data, error }, { identity, resolveOutbound }] = await Promise.all([
    loaded?.feed !== undefined ? { data: loaded.feed, error: null } : db.rpc("hommio_card_community", { p_sn: card.sn }),
    cardPagePresentation(card, loaded?.presentation),
  ]);
  if (error) throw error;
  if (!data) {
    errorJson(res, 404, "This card has not been registered.");
    return;
  }
  const posts = (data.posts as CommunityRow[]).map((row) => ({
    id: row.id,
    title: row.title?.trim() || null,
    body: row.body,
    author: row.author,
    authorDisplayName: row.author_display_name?.trim() || null,
    authorAvatarUrl: publicUrl(row.author_avatar_url),
    source: row.source,
    original: resolveOutbound(row.source_url, row.source),
    imageUrl: publicUrl(row.image_url),
    time: row.posted_at,
    rating: row.rating,
    tags: row.topics.map((tag) => tag.trim()).filter(Boolean),
    saved: row.saved,
    product: {
      id: row.product_id,
      title: row.product_title,
      price: row.product_price,
      imageUrl: publicUrl(row.product_image),
      url: resolveOutbound(row.product_url,"community"),
    },
  }));
  json(res, 200, { ...identity, communityAvailable: posts.length > 0, posts, ...(localCommerceEnabled(card) && { bookmarkOperationIds: true }) });
}
