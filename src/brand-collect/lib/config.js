import { readConfiguredBrandName } from "../../repositories/brand-identity.repo.js";
import {
  getCurrentBrandConfig,
  getFirstBrandConfigByCustomerId,
} from './magnetBrandParam.js';
import { listProducts } from './products.js';

export async function getConfiguredInfo(customerId, options = {}) {
  const [brand, products, brandName] = await Promise.all([
    options.customerScopedBrandInfo
      ? getFirstBrandConfigByCustomerId(customerId)
      : getCurrentBrandConfig(customerId),
    options.brandOnly ? [] : listProducts({ limit: 1 }),
    readConfiguredBrandName(customerId),
  ]);

  return {
    brand: brand || brandName ? { ...brand, brandName } : null,
    product: products[0] ?? null,
  };
}
