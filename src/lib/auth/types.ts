import type { User } from "@supabase/supabase-js";
import type { createSupabaseServer } from "../supabase/server.js";

export type CustomerProductLine = "dtc" | "asin_plus" | "both";
export const WORKSPACE_READONLY_STATUS = 4;

export interface CustomerRecord {
  id: number;
  auth_user_id: string;
  nickname: string | null;
  email: string | null;
  avatar_url: string | null;
  status: number | null;
  product_line?: CustomerProductLine | null;
}

export type WorkspaceAuthUser = Pick<User, "id" | "email" | "user_metadata">;

export interface CurrentCustomer {
  authUser: WorkspaceAuthUser;
  customer: CustomerRecord;
  supabase: ReturnType<typeof createSupabaseServer>;
}
