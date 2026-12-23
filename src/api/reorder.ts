import { canOperate } from "../lib/auth/types.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { AuthError } from "../lib/auth/errors.js";
import { ReorderValidationError } from "../reorder/amazon-url.js";
import {
  getReorderAmazonSetup,
  saveReorderAmazonSetup,
  type SaveReorderAmazonSetupInput,
} from "../services/reorder-amazon.service.js";
import {
  createReorderProduct,
  getReorderProduct,
  importReorderProducts,
  listReorderProducts,
  type CreateReorderProductInput,
} from "../services/reorder-product.service.js";
import {
  getReorderBatchDetail,
  getReorderOrderDetail,
  listReorderOrdersAndBatches,
  listReorderProductBatches,
  saveReorderAllocations,
  saveReorderBrandBatch,
  deleteReorderBrandBatch,
  submitReorderAllocations,
  submitReorderBrandBatches,
  transitionReorderBatchActivation,
} from "../services/reorder-fulfillment.service.js";
import {
  createAmazonPromotion,
  featureReorderDiscount,
  getReorderDiscount,
  importAmazonCoupons,
  importSingleUseClaimCodes,
  listReorderDiscounts,
  mapReorderDiscountProducts,
  previewAmazonCouponImport,
  updateReorderDiscount,
  type CreatePromotionInput,
} from "../services/reorder-discount.service.js";
import {
  ConsumerPublishValidationError,
  markPublishedClaimCodeCopied,
  previewReorderConsumerExperience,
  resolvePublishedReorderExperience,
  startPublishedReorderSurvey,
  submitPublishedReorderSurvey,
} from "../services/reorder-consumer.service.js";
import {
  ReorderSurveyValidationError,
  exportAnonymousSurveyResponses,
  getReorderSurvey,
  getReorderSurveyResults,
  listReorderSurveys,
  saveReorderSurvey,
  transitionReorderSurvey,
} from "../services/reorder/survey-service.js";
import type { ReorderSurveyDraft } from "../services/reorder/survey-contract.js";
import {
  assertRequestCanWriteConfig,
  getRequestConfigCustomerId,
  getRequestCustomerId,
  requireCurrentCustomer,
} from "./tenant-context.js";
import { errorJson, json, readJsonBody } from "./http.js";

function isBrandHubResource(req: IncomingMessage): boolean {
  return new URL(req.url || "/", "http://localhost").searchParams.get("view") === "brand-hub";
}

async function reorderResourceScope(req: IncomingMessage, res: ServerResponse) {
  if (!isBrandHubResource(req)) {
    return { customerId: await getRequestConfigCustomerId(req, res) };
  }
  res.setHeader("Cache-Control", "private, no-store");
  const { customer } = await requireCurrentCustomer(req, res);
  return { customerId: Number(customer.id), canWrite: canOperate(Number(customer.status)) };
}

function handleError(res: ServerResponse, error: unknown, fallback: string): void {
  if (error instanceof AuthError) {
    errorJson(res, error.statusCode, error.message);
    return;
  }
  if (error instanceof ReorderValidationError) {
    if (error instanceof ReorderSurveyValidationError) {
      json(res, error.statusCode, { error: error.message, errors: error.issues });
      return;
    }
    if (error instanceof ConsumerPublishValidationError) {
      json(res, error.statusCode, { error: error.message, errors: error.errors });
      return;
    }
    errorJson(res, error.statusCode, error.message);
    return;
  }
  console.error(`[reorder] ${fallback}`, error);
  const detail = error && typeof error === "object" && "message" in error
    ? String((error as { message?: unknown }).message || fallback)
    : fallback;
  errorJson(res, 500, detail || fallback);
}

function consumerError(res: ServerResponse, error: unknown, message: string): void {
  if (error instanceof ReorderValidationError || error instanceof SyntaxError) {
    errorJson(res, error instanceof ReorderValidationError ? error.statusCode : 400, message);
    return;
  }
  console.error("[reorder-consumer]", error);
  errorJson(res, 500, message);
}

function surveyFilter(url: URL) {
  return {
    productId: url.searchParams.get("product_id"),
    batchId: url.searchParams.get("batch_id"),
    from: url.searchParams.get("from"),
    to: url.searchParams.get("to"),
  };
}

export async function handleListReorderSurveys(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
  try {
    const customerId = await getRequestConfigCustomerId(req, res);
    json(res, 200, { surveys: await listReorderSurveys(customerId, {
      productId: url.searchParams.get("product_id"),
      status: url.searchParams.get("status"),
    }) });
  } catch (error) {
    handleError(res, error, "Failed to load Surveys");
  }
}

export async function handleCreateReorderSurvey(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    const input = await readJsonBody<ReorderSurveyDraft>(req);
    await assertRequestCanWriteConfig(req, res);
    const customerId = await getRequestCustomerId(req, res);
    json(res, 201, await saveReorderSurvey(customerId, null, input));
  } catch (error) {
    handleError(res, error, "Failed to create Survey");
  }
}

export async function handleGetReorderSurvey(req: IncomingMessage, res: ServerResponse, rawId: string): Promise<void> {
  try {
    const customerId = await getRequestConfigCustomerId(req, res);
    const survey = await getReorderSurvey(customerId, decodeUuid(rawId, "Survey ID"));
    if (!survey) return errorJson(res, 404, "Survey not found");
    json(res, 200, survey);
  } catch (error) {
    handleError(res, error, "Failed to load Survey");
  }
}

export async function handleUpdateReorderSurvey(req: IncomingMessage, res: ServerResponse, rawId: string): Promise<void> {
  try {
    const input = await readJsonBody<ReorderSurveyDraft>(req);
    await assertRequestCanWriteConfig(req, res);
    const customerId = await getRequestCustomerId(req, res);
    const survey = await saveReorderSurvey(customerId, decodeUuid(rawId, "Survey ID"), input);
    if (!survey) return errorJson(res, 404, "Survey not found");
    json(res, 200, survey);
  } catch (error) {
    handleError(res, error, "Failed to update Survey");
  }
}

export async function handleTransitionReorderSurvey(
  req: IncomingMessage,
  res: ServerResponse,
  rawId: string,
  action: "schedule" | "open" | "close",
): Promise<void> {
  try {
    await assertRequestCanWriteConfig(req, res);
    const customerId = await getRequestCustomerId(req, res);
    const survey = await transitionReorderSurvey(customerId, decodeUuid(rawId, "Survey ID"), action);
    if (!survey) return errorJson(res, 404, "Survey not found");
    json(res, 200, survey);
  } catch (error) {
    handleError(res, error, `Failed to ${action} Survey`);
  }
}

export async function handleGetReorderSurveyResults(
  req: IncomingMessage,
  res: ServerResponse,
  rawId: string,
  url: URL,
  csv = false,
): Promise<void> {
  try {
    const customerId = await getRequestConfigCustomerId(req, res);
    const result = await getReorderSurveyResults(customerId, decodeUuid(rawId, "Survey ID"), surveyFilter(url));
    if (!result) return errorJson(res, 404, "Survey not found");
    if (csv) {
      const body = exportAnonymousSurveyResponses({
        version: result.survey.version,
        contexts: result.contexts,
        responses: result.responses,
      });
      res.writeHead(200, {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="reorder-survey-${result.survey.id}-responses.csv"`,
        "Cache-Control": "private, no-store",
      });
      res.end(body);
      return;
    }
    const { contexts: _contexts, responses: _responses, ...publicResult } = result;
    json(res, 200, publicResult);
  } catch (error) {
    handleError(res, error, "Failed to load Survey results");
  }
}

export async function handlePreviewReorderConsumerExperience(
  req: IncomingMessage,
  res: ServerResponse,
  rawBatchId: string,
): Promise<void> {
  try {
    const input = await readJsonBody<{ selectedDiscountIds?: unknown }>(req);
    const customerId = await getRequestConfigCustomerId(req, res);
    const preview = await previewReorderConsumerExperience(
      customerId,
      decodeUuid(rawBatchId, "Batch ID"),
      input.selectedDiscountIds,
    );
    if (!preview) return errorJson(res, 404, "Batch not found");
    json(res, 200, preview);
  } catch (error) {
    handleError(res, error, "Failed to preview Consumer Experience");
  }
}

export async function handleGetPublishedReorderExperience(
  res: ServerResponse,
  rawFcId: string,
): Promise<void> {
  try {
    res.setHeader("Cache-Control", "private, no-store");
    const experience = await resolvePublishedReorderExperience(decodeURIComponent(rawFcId));
    if (!experience) return errorJson(res, 404, "Not an FC Reorder ID");
    json(res, 200, experience);
  } catch (error) {
    consumerError(res, error, "Your magnet couldn’t open. Please try again.");
  }
}

export async function handleMarkPublishedClaimCodeCopied(
  res: ServerResponse,
  rawFcId: string,
  rawDiscountId: string,
): Promise<void> {
  try {
    res.setHeader("Cache-Control", "private, no-store");
    const result = await markPublishedClaimCodeCopied(
      decodeURIComponent(rawFcId),
      decodeUuid(rawDiscountId, "Discount ID"),
    );
    if (!result) return errorJson(res, 404, "Published Claim Code not found");
    json(res, 200, result);
  } catch (error) {
    consumerError(res, error, "Please try again.");
  }
}

export async function handleStartPublishedReorderSurvey(
  res: ServerResponse,
  rawFcId: string,
  rawSurveyId: string,
): Promise<void> {
  try {
    res.setHeader("Cache-Control", "private, no-store");
    const result = await startPublishedReorderSurvey(
      decodeURIComponent(rawFcId),
      decodeUuid(rawSurveyId, "Survey ID"),
    );
    if (!result) return errorJson(res, 404, "Published Survey not found");
    json(res, 200, result);
  } catch (error) {
    consumerError(res, error, "Your survey couldn’t open. Please try again.");
  }
}

export async function handleSubmitPublishedReorderSurvey(
  req: IncomingMessage,
  res: ServerResponse,
  rawFcId: string,
  rawSurveyId: string,
): Promise<void> {
  try {
    res.setHeader("Cache-Control", "private, no-store");
    const input = await readJsonBody<{ responseId?: unknown; answers?: unknown }>(req);
    const responseId = decodeUuid(String(input.responseId ?? ""), "Survey response ID");
    const result = await submitPublishedReorderSurvey(
      decodeURIComponent(rawFcId),
      decodeUuid(rawSurveyId, "Survey ID"),
      responseId,
      input.answers,
    );
    if (!result) return errorJson(res, 404, "Published Survey not found");
    json(res, 200, result);
  } catch (error) {
    consumerError(res, error, "We couldn’t confirm your survey submission.");
  }
}

export async function handleGetReorderAmazonSetup(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  try {
    const { customerId, canWrite } = await reorderResourceScope(req, res);
    json(res, 200, { ...await getReorderAmazonSetup(customerId), canWrite });
  } catch (error) {
    handleError(res, error, "Failed to load Amazon setup");
  }
}

export async function handlePutReorderAmazonSetup(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  try {
    const input = await readJsonBody<SaveReorderAmazonSetupInput>(req);
    await assertRequestCanWriteConfig(req, res, "admin");
    const customerId = await getRequestCustomerId(req, res);
    json(res, 200, await saveReorderAmazonSetup(customerId, input));
  } catch (error) {
    handleError(res, error, "Failed to save Amazon setup");
  }
}

export async function handleListReorderProducts(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  try {
    const { customerId, canWrite } = await reorderResourceScope(req, res);
    json(res, 200, { products: await listReorderProducts(customerId), canWrite });
  } catch (error) {
    handleError(res, error, "Failed to load Amazon Catalog Items");
  }
}

export async function handleCreateReorderProduct(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  try {
    const input = await readJsonBody<CreateReorderProductInput>(req);
    await assertRequestCanWriteConfig(req, res);
    const customerId = await getRequestCustomerId(req, res);
    json(res, 201, await createReorderProduct(customerId, input, { brandHub: isBrandHubResource(req) }));
  } catch (error) {
    handleError(res, error, "Failed to create Amazon Catalog Item");
  }
}

export async function handleImportReorderProducts(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  try {
    const input = await readJsonBody<{ csv?: unknown }>(req);
    await assertRequestCanWriteConfig(req, res);
    const customerId = await getRequestCustomerId(req, res);
    json(res, 200, await importReorderProducts(customerId, input.csv, { brandHub: isBrandHubResource(req) }));
  } catch (error) {
    handleError(res, error, "Failed to import Amazon Catalog Items");
  }
}

export async function handleGetReorderProduct(
  req: IncomingMessage,
  res: ServerResponse,
  rawId: string,
): Promise<void> {
  try {
    const id = decodeURIComponent(rawId);
    if (!/^[0-9a-f-]{36}$/i.test(id)) {
      throw new ReorderValidationError("Invalid Amazon Catalog Item ID");
    }
    const { customerId } = await reorderResourceScope(req, res);
    const product = await getReorderProduct(customerId, id);
    if (!product) {
      errorJson(res, 404, "Amazon Catalog Item not found");
      return;
    }
    json(res, 200, product);
  } catch (error) {
    handleError(res, error, "Failed to load Amazon Catalog Item");
  }
}

function decodeUuid(raw: string, label: string): string {
  const id = decodeURIComponent(raw);
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    throw new ReorderValidationError(`Invalid ${label}`);
  }
  return id;
}

function decodeOrderNumber(raw: string): string {
  const orderNumber = decodeURIComponent(raw).trim();
  if (!orderNumber || orderNumber.length > 100) {
    throw new ReorderValidationError("Invalid FC Order ID");
  }
  return orderNumber;
}

async function readDiscountFileBody<T>(req: IncomingMessage): Promise<T> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const rawChunk of req) {
    const chunk = Buffer.isBuffer(rawChunk) ? rawChunk : Buffer.from(rawChunk);
    bytes += chunk.length;
    if (bytes > 7 * 1024 * 1024) {
      throw new ReorderValidationError("Import request is limited to 7 MB", 413);
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as T;
  } catch {
    throw new ReorderValidationError("Import request is not valid JSON");
  }
}

export async function handleListReorderOrdersAndBatches(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  try {
    const customerId = await getRequestConfigCustomerId(req, res);
    json(res, 200, await listReorderOrdersAndBatches(customerId));
  } catch (error) {
    handleError(res, error, "Failed to load FC Orders and Batches");
  }
}

export async function handleGetReorderOrder(
  req: IncomingMessage,
  res: ServerResponse,
  rawOrderNumber: string,
): Promise<void> {
  try {
    const customerId = await getRequestConfigCustomerId(req, res);
    const detail = await getReorderOrderDetail(customerId, decodeOrderNumber(rawOrderNumber));
    if (!detail) return errorJson(res, 404, "FC Order not found");
    json(res, 200, detail);
  } catch (error) {
    handleError(res, error, "Failed to load FC Order");
  }
}

export async function handleSaveReorderAllocations(
  req: IncomingMessage,
  res: ServerResponse,
  rawOrderNumber: string,
): Promise<void> {
  try {
    const input = await readJsonBody<{ allocations?: unknown }>(req);
    await assertRequestCanWriteConfig(req, res);
    const customerId = await getRequestCustomerId(req, res);
    const allocations = await saveReorderAllocations(
      customerId,
      decodeOrderNumber(rawOrderNumber),
      input.allocations,
    );
    if (!allocations) return errorJson(res, 404, "FC Order not found");
    json(res, 200, { allocations });
  } catch (error) {
    handleError(res, error, "Failed to save Amazon Catalog Item Allocation");
  }
}

export async function handleSubmitReorderAllocations(
  req: IncomingMessage,
  res: ServerResponse,
  rawOrderNumber: string,
): Promise<void> {
  try {
    await assertRequestCanWriteConfig(req, res);
    const customerId = await getRequestCustomerId(req, res);
    const state = await submitReorderAllocations(customerId, decodeOrderNumber(rawOrderNumber));
    if (!state) return errorJson(res, 404, "FC Order not found");
    json(res, 200, state);
  } catch (error) {
    handleError(res, error, "Failed to submit Amazon Catalog Item Allocation");
  }
}

export async function handleCreateReorderBrandBatch(
  req: IncomingMessage,
  res: ServerResponse,
  rawOrderNumber: string,
): Promise<void> {
  try {
    const input = await readJsonBody(req);
    await assertRequestCanWriteConfig(req, res);
    const customerId = await getRequestCustomerId(req, res);
    const batch = await saveReorderBrandBatch(customerId, decodeOrderNumber(rawOrderNumber), input);
    if (!batch) return errorJson(res, 404, "FC Order not found");
    json(res, 201, batch);
  } catch (error) {
    handleError(res, error, "Failed to create Batch");
  }
}

export async function handleUpdateReorderBrandBatch(
  req: IncomingMessage,
  res: ServerResponse,
  rawOrderNumber: string,
  rawBatchId: string,
): Promise<void> {
  try {
    const input = await readJsonBody(req);
    await assertRequestCanWriteConfig(req, res);
    const customerId = await getRequestCustomerId(req, res);
    const batch = await saveReorderBrandBatch(
      customerId,
      decodeOrderNumber(rawOrderNumber),
      input,
      decodeUuid(rawBatchId, "Batch ID"),
    );
    if (!batch) return errorJson(res, 404, "FC Order not found");
    json(res, 200, batch);
  } catch (error) {
    handleError(res, error, "Failed to update Batch");
  }
}

export async function handleDeleteReorderBrandBatch(
  req: IncomingMessage,
  res: ServerResponse,
  rawOrderNumber: string,
  rawBatchId: string,
): Promise<void> {
  try {
    await assertRequestCanWriteConfig(req, res);
    const customerId = await getRequestCustomerId(req, res);
    const result = await deleteReorderBrandBatch(
      customerId,
      decodeOrderNumber(rawOrderNumber),
      decodeUuid(rawBatchId, "Batch ID"),
    );
    if (!result) return errorJson(res, 404, "Batch not found");
    json(res, 200, result);
  } catch (error) {
    handleError(res, error, "Failed to delete Batch");
  }
}

export async function handleSubmitReorderBrandBatches(
  req: IncomingMessage,
  res: ServerResponse,
  rawOrderNumber: string,
): Promise<void> {
  try {
    await assertRequestCanWriteConfig(req, res);
    const customerId = await getRequestCustomerId(req, res);
    const state = await submitReorderBrandBatches(customerId, decodeOrderNumber(rawOrderNumber));
    if (!state) return errorJson(res, 404, "FC Order not found");
    json(res, 200, state);
  } catch (error) {
    handleError(res, error, "Failed to submit Batches for production");
  }
}

export async function handleGetReorderBatch(
  req: IncomingMessage,
  res: ServerResponse,
  rawBatchId: string,
): Promise<void> {
  try {
    const customerId = await getRequestConfigCustomerId(req, res);
    const batch = await getReorderBatchDetail(customerId, decodeUuid(rawBatchId, "Batch ID"));
    if (!batch) return errorJson(res, 404, "Batch not found");
    json(res, 200, batch);
  } catch (error) {
    handleError(res, error, "Failed to load Batch");
  }
}

export async function handlePutReorderBatchActivation(
  req: IncomingMessage,
  res: ServerResponse,
  rawBatchId: string,
): Promise<void> {
  try {
    const input = await readJsonBody<{ selectedDiscountIds?: unknown }>(req);
    await assertRequestCanWriteConfig(req, res);
    const customerId = await getRequestCustomerId(req, res);
    const batch = await transitionReorderBatchActivation(
      customerId,
      decodeUuid(rawBatchId, "Batch ID"),
      { selectedDiscountIds: input.selectedDiscountIds },
    );
    if (!batch) return errorJson(res, 404, "Batch not found");
    json(res, 200, batch);
  } catch (error) {
    handleError(res, error, "Failed to update Batch activation");
  }
}

export async function handleListReorderProductBatches(
  req: IncomingMessage,
  res: ServerResponse,
  rawProductId: string,
): Promise<void> {
  try {
    const customerId = await getRequestConfigCustomerId(req, res);
    const productId = decodeUuid(rawProductId, "Amazon Catalog Item ID");
    json(res, 200, await listReorderProductBatches(customerId, productId));
  } catch (error) {
    handleError(res, error, "Failed to load Amazon Catalog Item Batches");
  }
}

export async function handleListReorderDiscounts(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    const { customerId, canWrite } = await reorderResourceScope(req, res);
    json(res, 200, { discounts: await listReorderDiscounts(customerId), canWrite });
  } catch (error) {
    handleError(res, error, "Failed to load Discounts");
  }
}

export async function handleGetReorderDiscount(
  req: IncomingMessage,
  res: ServerResponse,
  rawDiscountId: string,
): Promise<void> {
  try {
    const { customerId } = await reorderResourceScope(req, res);
    const discount = await getReorderDiscount(customerId, decodeUuid(rawDiscountId, "Discount ID"));
    if (!discount) return errorJson(res, 404, "Discount not found");
    json(res, 200, discount);
  } catch (error) {
    handleError(res, error, "Failed to load Discount");
  }
}

export async function handlePreviewReorderCoupons(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    const input = await readDiscountFileBody<{ sellingAccountId?: unknown; fileName?: unknown; fileBase64?: unknown }>(req);
    const { customerId, canWrite } = await reorderResourceScope(req, res);
    if (canWrite === false) await assertRequestCanWriteConfig(req, res);
    json(res, 200, await previewAmazonCouponImport(customerId, input));
  } catch (error) {
    handleError(res, error, "Failed to preview Amazon Coupons");
  }
}

export async function handleImportReorderCoupons(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    const input = await readDiscountFileBody<{
      sellingAccountId?: unknown;
      fileName?: unknown;
      fileBase64?: unknown;
      assignments?: unknown;
      acknowledgeUnmappedColumns?: unknown;
      isVisibleOnFc?: unknown;
    }>(req);
    await assertRequestCanWriteConfig(req, res);
    const customerId = await getRequestCustomerId(req, res);
    json(res, 201, await importAmazonCoupons(customerId, input));
  } catch (error) {
    handleError(res, error, "Failed to import Amazon Coupons");
  }
}

export async function handleCreateReorderPromotion(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    const input = await readJsonBody<CreatePromotionInput>(req);
    await assertRequestCanWriteConfig(req, res);
    const customerId = await getRequestCustomerId(req, res);
    json(res, 201, await createAmazonPromotion(customerId, input));
  } catch (error) {
    handleError(res, error, "Failed to register Amazon Promotion");
  }
}

export async function handleUpdateReorderDiscount(
  req: IncomingMessage,
  res: ServerResponse,
  rawDiscountId: string,
): Promise<void> {
  try {
    const input = await readJsonBody<{ couponType?: unknown; amazonConfirmed?: unknown; codeLowThreshold?: unknown; isVisibleOnFc?: unknown }>(req);
    await assertRequestCanWriteConfig(req, res);
    const customerId = await getRequestCustomerId(req, res);
    const discount = await updateReorderDiscount(customerId, decodeUuid(rawDiscountId, "Discount ID"), input);
    if (!discount) return errorJson(res, 404, "Discount not found");
    json(res, 200, discount);
  } catch (error) {
    handleError(res, error, "Failed to update Discount");
  }
}

export async function handleImportReorderClaimCodes(
  req: IncomingMessage,
  res: ServerResponse,
  rawDiscountId: string,
): Promise<void> {
  try {
    const input = await readDiscountFileBody<{ fileName?: unknown; fileBase64?: unknown }>(req);
    await assertRequestCanWriteConfig(req, res);
    const customerId = await getRequestCustomerId(req, res);
    json(res, 201, await importSingleUseClaimCodes(
      customerId,
      decodeUuid(rawDiscountId, "Discount ID"),
      input,
    ));
  } catch (error) {
    handleError(res, error, "Failed to import Single-use Claim Codes");
  }
}

export async function handleMapReorderDiscountProducts(
  req: IncomingMessage,
  res: ServerResponse,
  rawDiscountId: string,
): Promise<void> {
  try {
    const input = await readJsonBody<{ productVersionIds?: unknown }>(req);
    await assertRequestCanWriteConfig(req, res);
    const customerId = await getRequestCustomerId(req, res);
    const discount = await mapReorderDiscountProducts(
      customerId,
      decodeUuid(rawDiscountId, "Discount ID"),
      input.productVersionIds,
    );
    if (!discount) return errorJson(res, 404, "Discount not found");
    json(res, 200, discount);
  } catch (error) {
    handleError(res, error, "Failed to map Discount Amazon Catalog Items");
  }
}

export async function handleFeatureReorderDiscount(
  req: IncomingMessage,
  res: ServerResponse,
  rawDiscountId: string,
): Promise<void> {
  try {
    const input = await readJsonBody<{ productVersionId?: unknown }>(req);
    await assertRequestCanWriteConfig(req, res);
    const customerId = await getRequestCustomerId(req, res);
    json(res, 200, await featureReorderDiscount(
      customerId,
      decodeUuid(rawDiscountId, "Discount ID"),
      String(input.productVersionId ?? ""),
    ));
  } catch (error) {
    handleError(res, error, "Failed to set Featured Discount");
  }
}
