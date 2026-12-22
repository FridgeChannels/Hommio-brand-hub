import type { ServerResponse } from "node:http";
import { getSupabase } from "../supabase/admin.js";
import { appendSetCookies, serializeCookie } from "../supabase/cookies.js";

export const TEAM_COOKIE = "hommio_team";
export const membershipId = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export function selectTeam(res: ServerResponse, id: string) {
  appendSetCookies(res, [serializeCookie(TEAM_COOKIE, id, {
    path: "/", httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production",
    ...(id ? {} : {maxAge: 0}),
  })]);
}

export async function brandTeam(actor: string, action: "list" | "add" | "remove" | "open",
  id: string | null = null, email: string | null = null) {
  const {data, error} = await getSupabase().rpc("hommio_brand_team", {
    p_actor: actor, p_action: action, p_membership: id, p_email: email,
  });
  if (error) throw error;
  return data;
}
