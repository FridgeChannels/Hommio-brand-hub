// A detached store keeps its ready row to protect the points program and issued coupons.
// A store awaiting reauthorization still has its credential reference and remains bound.
export function isTokiBound(row: { status: string; secret_ref: string | null } | null | undefined): boolean {
  return row?.status === "ready" && Boolean(row.secret_ref?.trim());
}
