// A detached store keeps its ready row to protect the points program and issued coupons.
// A store awaiting reauthorization still has its credential reference and remains bound.
export function isTokiBound(row: { status: string; secret_ref: string | null } | null | undefined): boolean {
  return row?.status === "ready" && Boolean(row.secret_ref?.trim());
}

// OAuth activation saves the directory and checked_at together. A merchant key check only verifies credentials.
export function membershipSyncTime(row: {
  secret_ref?: string | null;
  checked_at?: string | null;
  toki_memberships_synced_at?: string | null;
}, customerId: number) {
  const manual = row.toki_memberships_synced_at;
  const activation = row.secret_ref === "HOMMIO_TOKI_OAUTH_" + customerId ? row.checked_at : null;
  if (activation && (!manual || Date.parse(activation) > Date.parse(manual))) return activation;
  return manual ?? null;
}
