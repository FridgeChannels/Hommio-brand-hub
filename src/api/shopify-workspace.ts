import { createHash } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { getSupabase } from "../clients/supabase.client.js";
import { ensureCurrentCustomer } from "../lib/auth/ensureCurrentCustomer.js";
import { createSupabaseServer } from "../lib/supabase/server.js";

export type ShopWorkspace = { customerId: number; authUserId: string; email: string; shopId: string };

// This identity is only for a workspace created through Shopify. A store's
// contact email must never sign a merchant into an existing Brand Hub account.
function workspaceEmail(clientId: string, shopId: string) {
  const key = createHash("sha256").update(clientId + ":" + shopId).digest("hex");
  return key + "@shopify.hommio.invalid";
}

export async function findShopWorkspace(customerId: number, clientId: string, shop: string): Promise<ShopWorkspace | null> {
  const db = getSupabase();
  const { data: account, error } = await db.from("customer").select("auth_user_id,status,product_line")
    .eq("id", customerId).single();
  if (error) throw error;
  if (!account.auth_user_id || account.status !== 1 || account.product_line !== "dtc") return null;
  const result = await db.auth.admin.getUserById(account.auth_user_id);
  if (result.error) throw result.error;
  const user = result.data.user;
  const identity = user.app_metadata.hommio_shopify;
  if (!identity || identity.clientId !== clientId || identity.shop !== shop || !identity.shopId ||
      user.email !== workspaceEmail(clientId, identity.shopId)) return null;
  return { customerId, authUserId: user.id, email: user.email, shopId: identity.shopId };
}

export async function createShopWorkspace(clientId: string, shop: string, shopId: string, name: string): Promise<ShopWorkspace> {
  const db = getSupabase();
  const email = workspaceEmail(clientId, shopId);
  const { data, error } = await db.auth.admin.createUser({
    email, email_confirm: true, user_metadata: { nickname: name },
    app_metadata: { hommio_shopify: { clientId, shop, shopId } },
  });
  if (error) {
    // A previous attempt may have created the identity before the binding was saved.
    if (error.code !== "email_exists" && error.code !== "user_already_exists") throw error;
    const previous = await db.from("customer").select("id").eq("email", email).single();
    if (previous.error) throw previous.error;
    const workspace = await findShopWorkspace(previous.data.id, clientId, shop);
    if (!workspace || workspace.shopId !== shopId) throw error;
    return workspace;
  }
  const account = await ensureCurrentCustomer(data.user);
  if (account.auth_user_id !== data.user.id) throw new Error("Shopify workspace creation failed.");
  const saved = await db.from("customer").update({ nickname: name, status: 1, product_line: "dtc" })
    .eq("id", account.id).eq("auth_user_id", data.user.id).select("id").single();
  if (saved.error) throw saved.error;
  return { customerId: account.id, authUserId: data.user.id, email, shopId };
}

export async function signInShopWorkspace(req: IncomingMessage, res: ServerResponse, workspace: ShopWorkspace) {
  // Exchange the one-time token on the server. Never put it in browser history or email.
  const link = await getSupabase().auth.admin.generateLink({ type: "magiclink", email: workspace.email });
  if (link.error || link.data.user.id !== workspace.authUserId) throw new Error("Shopify workspace identity changed.");
  const auth = createSupabaseServer(req, res).auth;
  const session = await auth.verifyOtp({ type: "magiclink", token_hash: link.data.properties.hashed_token });
  if (session.error || session.data.user?.id !== workspace.authUserId || !session.data.session) {
    throw new Error("Shopify workspace sign-in failed.");
  }
}
