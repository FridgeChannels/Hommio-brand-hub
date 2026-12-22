import type { User } from "@supabase/supabase-js";
import type { createSupabaseServer } from "../supabase/server.js";

export type CustomerProductLine = "dtc" | "asin_plus" | "both";
export const WORKSPACE_READONLY_STATUS = 4;
export const WORKSPACE_MEMBER_STATUS = 5;
// A login identity without a personal store. Never a writable workspace.
export const INVITED_ACCOUNT_STATUS = 6;

export function canOperate(status: number | null) {
  return status === 1 || status === WORKSPACE_MEMBER_STATUS;
}

export interface CustomerRecord {
  id: number;
  auth_user_id: string;
  nickname: string | null;
  email: string | null;
  avatar_url: string | null;
  status: number | null;
  product_line?: CustomerProductLine | null;
}

export type WorkspaceAuthUser = Pick<User, "id" | "email" | "user_metadata"> & Partial<Pick<User, "app_metadata">>;

export interface CurrentCustomer {
  sharedOnly?: boolean;
  authUser: WorkspaceAuthUser;
  customer: CustomerRecord;
  supabase: ReturnType<typeof createSupabaseServer>;
}
