import * as amazonRepo from "../repositories/reorder-amazon.repo.js";
import * as productRepo from "../repositories/reorder-product.repo.js";
import {
  ReorderValidationError,
  normalizeAsin,
  validateSellerPdpUrl,
} from "../reorder/amazon-url.js";
import { parseReorderProductCsv } from "../reorder/product-csv.js";

export interface CreateReorderProductInput {
  sellingAccountId?: string;
  marketplaceCode?: string;
  sellerId?: string;
  productName: string;
  sku: string;
  variantSize?: string | null;
  imageUrl?: string | null;
  asin: string;
  amazonSellerPdpUrl: string;
  sellerOfferAvailable?: boolean;
  listingConfirmed?: boolean;
}

export async function listReorderProducts(customerId: number) {
  const [products, sellingAccounts] = await Promise.all([
    productRepo.listCurrentProducts(customerId),
    amazonRepo.listSellingAccounts(customerId),
  ]);
  const accounts = new Map(sellingAccounts.map((account) => [account.id, account]));
  return products.map((product) => ({
    ...product,
    sellingAccount: accounts.get(product.selling_account_id) ?? null,
  }));
}

export async function getReorderProduct(
  customerId: number,
  productVersionId: string,
) {
  const product = await productRepo.findProductVersion(customerId, productVersionId);
  if (!product) return null;
  const sellingAccount = await amazonRepo.findSellingAccount(
    customerId,
    product.selling_account_id,
  );
  return { ...product, sellingAccount };
}

function resolveSellingAccount(
  accounts: Awaited<ReturnType<typeof amazonRepo.listSellingAccounts>>,
  input: CreateReorderProductInput,
) {
  const active = accounts.filter((account) => account.status === "active");
  if (input.sellingAccountId) {
    return active.find((account) => account.id === input.sellingAccountId) ?? null;
  }
  if (!input.marketplaceCode?.trim() || !input.sellerId?.trim()) return null;
  const marketplace = input.marketplaceCode.trim().toUpperCase();
  const sellerId = input.sellerId.trim().toUpperCase();
  const matches = active.filter(
    (account) =>
      account.marketplace_code === marketplace
      && account.seller_id.toUpperCase() === sellerId,
  );
  return matches.length === 1 ? matches[0] : null;
}

function listingFields(
  input: CreateReorderProductInput,
  account: { marketplace_domain: string; seller_id: string },
  brandHub: boolean,
) {
  if (brandHub) {
    const productName = typeof input.productName === "string" ? input.productName.trim() : "";
    if (!productName) throw new ReorderValidationError("Enter a product name");
    const asin = normalizeAsin(typeof input.asin === "string" ? input.asin : "");
    const amazonSellerPdpUrl = validateSellerPdpUrl(input.amazonSellerPdpUrl, "Seller-specific Amazon URL", {
      marketplaceDomain: account.marketplace_domain,
      sellerId: account.seller_id,
      asin,
    });
    if (input.listingConfirmed !== true) throw new ReorderValidationError("Confirm this listing is correct");
    return { productName, asin, amazonSellerPdpUrl, listingConfirmed: input.listingConfirmed };
  }

  const asin = String(input.asin || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "").padEnd(10, "0").slice(0, 10);
  return {
    productName: String(input.productName || "").trim() || "Untitled Amazon Catalog Item",
    asin,
    amazonSellerPdpUrl: String(input.amazonSellerPdpUrl || "").trim() || "https://www.amazon.com/",
    listingConfirmed: true,
  };
}

export async function createReorderProduct(
  customerId: number,
  input: CreateReorderProductInput,
  { brandHub = false } = {},
) {
  const accounts = await amazonRepo.listSellingAccounts(customerId);
  const selected = resolveSellingAccount(accounts, input);
  if (brandHub && (!input.sellingAccountId || !selected)) {
    throw new ReorderValidationError("Select an active Selling Account");
  }
  const account = selected
    || accounts.find((item) => item.status === "active")
    || accounts[0];
  if (!account) {
    throw new ReorderValidationError("Select a Marketplace and Seller ID from Amazon setup");
  }

  const listing = listingFields(input, account, brandHub);

  return productRepo.createProductVersion({
    customerId,
    sellingAccountId: account.id,
    ...listing,
    sku: String(input.sku || "").trim(),
    variantSize: String(input.variantSize || "").trim() || null,
    imageUrl: input.imageUrl?.trim() || null,
    attributionUrl: listing.amazonSellerPdpUrl,
    sellerOfferAvailable: input.sellerOfferAvailable !== false,
  });
}

export async function importReorderProducts(customerId: number, csv: unknown, { brandHub = false } = {}) {
  const rows = parseReorderProductCsv(csv);
  const accounts = await amazonRepo.listSellingAccounts(customerId);
  const results: Array<{
    rowNumber: number;
    productName: string;
    productId?: string;
    error?: string;
  }> = [];

  for (const row of rows) {
    try {
      const sellerKey = row.sellerId.trim().toUpperCase();
      const matches = accounts.filter((account) =>
        account.status === "active"
        && account.marketplace_code === row.marketplaceCode
        && (
          account.seller_id.toUpperCase() === sellerKey
          || account.id === row.sellerId
          || account.label.trim().toLowerCase() === row.sellerId.trim().toLowerCase()
        ));
      if (matches.length !== 1) {
        throw new ReorderValidationError(
          matches.length ? "Seller ID is ambiguous" : "Marketplace and Seller ID do not match Amazon setup",
        );
      }
      const product = await createReorderProduct(customerId, {
        sellingAccountId: matches[0].id,
        productName: row.productName,
        sku: row.sku,
        variantSize: row.variantSize,
        imageUrl: row.imageUrl,
        asin: row.asin,
        amazonSellerPdpUrl: row.amazonSellerPdpUrl,
        sellerOfferAvailable: true,
        listingConfirmed: true,
      }, { brandHub });
      results.push({ rowNumber: row.rowNumber, productName: row.productName, productId: product.id });
    } catch (error) {
      results.push({
        rowNumber: row.rowNumber,
        productName: row.productName,
        error: error instanceof Error ? error.message : "Import failed",
      });
    }
  }

  return {
    imported: results.filter((result) => result.productId).length,
    rejected: results.filter((result) => result.error).length,
    results,
  };
}
