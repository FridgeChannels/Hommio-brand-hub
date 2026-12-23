import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/repositories/brand-identity.repo.js", () => ({ readBrandDisplayName: vi.fn(async (customerId: number) => `Configured ${customerId}`) }));
vi.mock("../../src/repositories/magnet.repo.js", () => ({
  getMagnetBySn: vi.fn(),
}));
vi.mock("../../src/repositories/magnet-brand-param.repo.js", () => ({
  findMagnetBrandParamByMagnetId: vi.fn(),
  findMagnetBrandParamBySn: vi.fn(),
}));

import * as magnetRepo from "../../src/repositories/magnet.repo.js";
import * as brandParamRepo from "../../src/repositories/magnet-brand-param.repo.js";
import { resolveFcExperience } from "../../src/services/fc-experience.service.js";

describe("resolveFcExperience via magnet_brand_param", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns unknown when magnet is missing", async () => {
    vi.mocked(magnetRepo.getMagnetBySn).mockResolvedValue(null);
    await expect(resolveFcExperience("ABC123")).resolves.toEqual({
      experience: "unknown",
      sn: "ABC123",
      reason: "magnet_not_found",
    });
  });

  it("returns dtc when brand param is dtc or missing", async () => {
    vi.mocked(magnetRepo.getMagnetBySn).mockResolvedValue({
      id: 11,
      customer_id: 3,
      sn: "DTC001",
      url: null,
      role: null,
      stage: null,
    });
    vi.mocked(brandParamRepo.findMagnetBrandParamByMagnetId).mockResolvedValue({
      id: 1,
      customer_id: 3,
      magnet_id: 11,
      magnet_sn: "DTC001",
      experience: "dtc",
      brand_name: "Brand",
      brand_logo: null,
      brand_wordmark_url: null,
      primary_color: null,
      secondary_color: null,
      website: null,
      store_website: null,
      amazon_asin_url: null,
      amazon_frontstore: null,
      product_name: null,
      product_image_url: null,
      asin_survey_campaign_id: null,
      discount_benefit: null,
      discount_claim_code: null,
      discount_ends_at: null,
      discount_asin: null,
    });
    await expect(resolveFcExperience("dtc001")).resolves.toEqual({
      experience: "dtc",
      sn: "DTC001",
      customerId: 3,
      magnetId: 11,
      brandLogo: null,
      brandName: "Configured 3",
    });
  });

  it("returns asin_plus when brand param experience is asin_plus", async () => {
    vi.mocked(magnetRepo.getMagnetBySn).mockResolvedValue({
      id: 22,
      customer_id: 9,
      sn: "ASIN01",
      url: null,
      role: null,
      stage: null,
    });
    vi.mocked(brandParamRepo.findMagnetBrandParamByMagnetId).mockResolvedValue({
      id: 2,
      customer_id: 9,
      magnet_id: 22,
      magnet_sn: "ASIN01",
      experience: "asin_plus",
      brand_name: "Brand",
      brand_logo: "https://cdn.example.com/brand.png",
      brand_wordmark_url: null,
      primary_color: null,
      secondary_color: null,
      website: null,
      store_website: null,
      amazon_asin_url: null,
      amazon_frontstore: null,
      product_name: null,
      product_image_url: null,
      asin_survey_campaign_id: null,
      discount_benefit: null,
      discount_claim_code: null,
      discount_ends_at: null,
      discount_asin: null,
    });
    await expect(resolveFcExperience("asin01")).resolves.toEqual({
      experience: "asin_plus",
      sn: "ASIN01",
      customerId: 9,
      magnetId: 22,
      brandLogo: "https://cdn.example.com/brand.png",
      brandName: "Configured 9",
    });
  });

  it("defaults to dtc when brand param row is missing", async () => {
    vi.mocked(magnetRepo.getMagnetBySn).mockResolvedValue({
      id: 33,
      customer_id: 1,
      sn: "LEGACY1",
      url: null,
      role: null,
      stage: null,
    });
    vi.mocked(brandParamRepo.findMagnetBrandParamByMagnetId).mockResolvedValue(null);
    vi.mocked(brandParamRepo.findMagnetBrandParamBySn).mockResolvedValue(null);
    await expect(resolveFcExperience("LEGACY1")).resolves.toEqual({
      experience: "dtc",
      sn: "LEGACY1",
      customerId: 1,
      magnetId: 33,
      brandLogo: null,
      brandName: "Configured 1",
    });
  });

  it("honors preferred asin_plus for dual-channel magnets", async () => {
    vi.mocked(magnetRepo.getMagnetBySn).mockResolvedValue({
      id: 9977,
      customer_id: 5,
      sn: "F180360D",
      url: null,
      role: null,
      stage: null,
    });
    vi.mocked(brandParamRepo.findMagnetBrandParamByMagnetId).mockImplementation(async (_id, experience) => {
      if (experience === "asin_plus") {
        return {
          id: 767,
          customer_id: 401,
          magnet_id: 9977,
          magnet_sn: "F180360D",
          experience: "asin_plus",
          brand_name: "Aiya",
          brand_logo: "https://cdn.example.com/aiya.png",
          brand_wordmark_url: null,
          primary_color: null,
          secondary_color: null,
          website: null,
          store_website: null,
          amazon_asin_url: null,
          amazon_frontstore: null,
          product_name: "Matcha",
          product_image_url: null,
          asin_survey_campaign_id: null,
          discount_benefit: null,
          discount_claim_code: null,
          discount_ends_at: null,
          discount_asin: null,
        };
      }
      return {
        id: 740,
        customer_id: 401,
        magnet_id: 9977,
        magnet_sn: "F180360D",
        experience: "dtc",
        brand_name: "Aiya",
        brand_logo: "https://cdn.example.com/aiya.png",
        brand_wordmark_url: null,
        primary_color: null,
        secondary_color: null,
        website: null,
        store_website: null,
        amazon_asin_url: null,
        amazon_frontstore: null,
        product_name: null,
        product_image_url: null,
        asin_survey_campaign_id: null,
        discount_benefit: null,
        discount_claim_code: null,
        discount_ends_at: null,
        discount_asin: null,
      };
    });
    await expect(resolveFcExperience("F180360D", "asin_plus")).resolves.toMatchObject({
      experience: "asin_plus",
      sn: "F180360D",
      magnetId: 9977,
      brandName: "Configured 5",
    });
    await expect(resolveFcExperience("F180360D")).resolves.toMatchObject({
      experience: "dtc",
      sn: "F180360D",
    });
  });

  it("serves the requested channel for investor rows and defaults to dtc", async () => {
    vi.mocked(magnetRepo.getMagnetBySn).mockResolvedValue({
      id: 44,
      customer_id: 7,
      sn: "INV001",
      url: null,
      role: null,
      stage: null,
    });
    vi.mocked(brandParamRepo.findMagnetBrandParamByMagnetId).mockResolvedValue({
      id: 4,
      customer_id: 7,
      magnet_id: 44,
      magnet_sn: "INV001",
      experience: "investor",
      brand_name: "Brand",
      brand_logo: null,
      brand_wordmark_url: null,
      primary_color: null,
      secondary_color: null,
      website: null,
      store_website: null,
      amazon_asin_url: null,
      amazon_frontstore: null,
      product_name: "Matcha",
      product_image_url: null,
      asin_survey_campaign_id: null,
      discount_benefit: null,
      discount_claim_code: null,
      discount_ends_at: null,
      discount_asin: null,
    });
    await expect(resolveFcExperience("INV001", "asin_plus")).resolves.toMatchObject({ experience: "asin_plus" });
    await expect(resolveFcExperience("INV001", "dtc")).resolves.toMatchObject({ experience: "dtc" });
    await expect(resolveFcExperience("INV001")).resolves.toMatchObject({ experience: "dtc" });
  });
});
