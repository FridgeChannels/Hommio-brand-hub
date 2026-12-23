import { cardPointSession } from "./card-point-session.js";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { Agent } from "undici";
import { env } from "../config/env.js";

let client: SupabaseClient | null = null;

// Retain idle TLS sockets to the database origin between dashboard visits.
const transport = new Agent({ allowH2: true, connections: 4, pipelining: 32, keepAliveTimeout: 600_000, keepAliveMaxTimeout: 600_000 });
export const supabaseFetch: typeof fetch = (input, init) => {
  const options = { ...init, dispatcher: transport };
  const points = cardPointSession();
  if (points?.hash) {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.pathname.startsWith("/rest/v1/")) {
      const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
      headers.set("x-hommio-points-session", points.hash);
      return fetch(input, { ...options, headers });
    }
  }
  return fetch(input, options);
};

export function getSupabase(): SupabaseClient {
  if (!client) {
    client = createClient(env.supabaseUrl(), env.supabaseServiceRoleKey(), {
      global: { fetch: supabaseFetch },
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return client;
}
