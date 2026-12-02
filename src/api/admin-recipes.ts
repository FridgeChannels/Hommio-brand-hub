import type { IncomingMessage, ServerResponse } from "node:http";
import { openRecipes, saveBrandRecipe } from "../brand-console/admin-recipes.js";
import type { Channel } from "../hommio/brand-console.js";
import { AuthError } from "../lib/auth/errors.js";
import { loadRecipes, loadProducts, freshWorkspace, persistRecipe } from "./brand-store.js";
import { errorJson, json, readJsonBody, toErrorMessage } from "./http.js";
import { getRequestCustomerId } from "./tenant-context.js";

function channelOf(value: unknown): Channel {
  return value === "amazon" ? "amazon" : "dtc";
}

export async function handleAdminRecipesApi(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  url: URL,
): Promise<boolean> {
  if (pathname !== "/api/admin/recipes") return false;

  let customerId = 0;
  try {
    customerId = await getRequestCustomerId(req, res);
  } catch (error) {
    const status = error instanceof AuthError ? error.statusCode : 401;
    errorJson(res, status, toErrorMessage(error, "Unauthorized"));
    return true;
  }

  try {
    const workspace = await freshWorkspace(customerId, loadRecipes, loadProducts);
    if (req.method === "GET") {
      json(res, 200, openRecipes(workspace, channelOf(url.searchParams.get("channel"))));
      return true;
    }
    if (req.method === "POST") {
      const body = await readJsonBody<Record<string, unknown>>(req);
      if (body.action !== "add-recipe") {
        errorJson(res, 400, "Unknown action");
        return true;
      }
      const title = String(body.title ?? "");
      const mate = String(body.mate ?? "");
      const view = saveBrandRecipe(workspace, {
        title,
        mate,
        channel: channelOf(body.channel),
      });
      await persistRecipe(customerId, workspace, title.trim(), mate.trim());
      json(res, 200, view);
      return true;
    }
    errorJson(res, 405, "Method not allowed");
    return true;
  } catch (error) {
    errorJson(res, 400, toErrorMessage(error, "Request failed"));
    return true;
  }
}
