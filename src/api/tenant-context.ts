import type { IncomingMessage, ServerResponse } from "node:http";
import { getCurrentCustomer } from "../lib/auth/getCurrentCustomer.js";
import { AuthError } from "../lib/auth/errors.js";
import { canOperate, WORKSPACE_MEMBER_STATUS, WORKSPACE_READONLY_STATUS, type CurrentCustomer } from "../lib/auth/types.js";

const READONLY_CONFIG_CUSTOMER_ID = 5;

function customerStatus(current: CurrentCustomer): number {
  return Number(current.customer.status);
}

function isReadonlyConfigStatus(status: number): boolean {
  return status === 2 || status === 3;
}

function readonlyError(status: number): AuthError {
  return new AuthError("This account is read-only", status === WORKSPACE_READONLY_STATUS ? 403 : 401);
}

function requireReadonlyMethod(req: IncomingMessage, current: CurrentCustomer): void {
  if (customerStatus(current) === WORKSPACE_READONLY_STATUS &&
      req.method && req.method !== "GET" && req.method !== "HEAD") {
    throw readonlyError(WORKSPACE_READONLY_STATUS);
  }
}

/**
 * 从已登录 Session 解析当前品牌 customer_id。
 * 禁止信任前端传入的 customerId。
 */
export async function getRequestCustomerId(
  req: IncomingMessage,
  res: ServerResponse,
  lookupCustomer?: Parameters<typeof getCurrentCustomer>[2],
): Promise<number> {
  const current = await getCurrentCustomer(req, res, lookupCustomer);
  if (!current) {
    throw new AuthError("Unauthorized");
  }
  requireReadonlyMethod(req, current);
  return Number(current.customer.id);
}

/**
 * 配置/后台展示读取用 customer_id：
 * - status=1：读取当前登录 customer
 * - status=2/3：旧演示配置
 * - 已绑定的只读成员：读取目标品牌
 */
export async function getRequestConfigCustomerId(
  req: IncomingMessage,
  res: ServerResponse,
  lookupCustomer?: Parameters<typeof getCurrentCustomer>[2],
): Promise<number> {
  const current = await getCurrentCustomer(req, res, lookupCustomer);
  if (!current) {
    throw new AuthError("Unauthorized");
  }
  requireReadonlyMethod(req, current);
  return configCustomerIdFor(current);
}

export function configCustomerIdFor(current: CurrentCustomer): number {
  return isReadonlyConfigStatus(customerStatus(current))
    ? READONLY_CONFIG_CUSTOMER_ID
    : Number(current.customer.id);
}

/** The account snapshot shared by the authenticated shell and its account endpoint. */
export function workspaceAccount(current: CurrentCustomer) {
  const status = customerStatus(current);
  return {
    authUser: { id: current.authUser.id, email: current.authUser.email },
    customer: current.customer,
    access: { status, ...(current.sharedOnly ? {sharedOnly:true} : {}), configCustomerId: configCustomerIdFor(current),
      role: status === 1 ? "Admin" : status === WORKSPACE_MEMBER_STATUS ? "Member" : undefined,
      canWriteConfig: canOperate(status), canWriteBrandInfo: status === 1 || status === 3 },
  };
}

/**
 * Brand Info 页面读取/保存用 customer_id：
 * - status=1/3：读取并保存当前登录 customer
 * - status=2：只读 demo customer=5
 */
export async function getRequestBrandInfoCustomerId(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<number> {
  const current = await getCurrentCustomer(req, res);
  if (!current) {
    throw new AuthError("Unauthorized");
  }
  return customerStatus(current) === 2
    ? READONLY_CONFIG_CUSTOMER_ID
    : Number(current.customer.id);
}

export async function getRequestBrandInfoContext(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<{
  customerId: number;
  status: number;
  customerScopedBrandInfo: boolean;
}> {
  const current = await getCurrentCustomer(req, res);
  if (!current) {
    throw new AuthError("Unauthorized");
  }
  const status = customerStatus(current);
  return {
    customerId:
      status === 2 ? READONLY_CONFIG_CUSTOMER_ID : Number(current.customer.id),
    status,
    customerScopedBrandInfo: status === 3 || status === WORKSPACE_READONLY_STATUS,
  };
}

export async function assertRequestCanWriteConfig(
  req: IncomingMessage,
  res: ServerResponse,
  scope: "operations" | "admin" = "operations",
): Promise<void> {
  const current = await getCurrentCustomer(req, res);
  if (!current) {
    throw new AuthError("Unauthorized");
  }
  const status = customerStatus(current);
  if (!canOperate(status)) throw readonlyError(status);
  if (scope === "admin" && status !== 1) {
    throw new AuthError("Only an Admin can change workspace settings.", 403);
  }
}

export async function assertRequestCanWriteBrandInfo(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const current = await getCurrentCustomer(req, res);
  if (!current) {
    throw new AuthError("Unauthorized");
  }
  const status = customerStatus(current);
  if (status === WORKSPACE_MEMBER_STATUS) throw new AuthError("Only an Admin can edit brand information.", 403);
  if (status !== 1 && status !== 3) {
    throw readonlyError(status);
  }
}

export async function requireCurrentCustomer(
  req: IncomingMessage,
  res: ServerResponse,
) {
  const current = await getCurrentCustomer(req, res);
  if (!current) {
    throw new AuthError("Unauthorized");
  }
  requireReadonlyMethod(req, current);
  return current;
}
