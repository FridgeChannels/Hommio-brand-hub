import { expect, it, vi } from "vitest";
import { getReorderAmazonSetup, saveReorderAmazonSetup } from "../../src/services/reorder-amazon.service.js";

const mocks = vi.hoisted(() => ({
  name: vi.fn(), getSettings: vi.fn(), listAccounts: vi.fn(), saveSettings: vi.fn(), saveAccount: vi.fn(),
}));
vi.mock("../../src/repositories/brand-identity.repo.js", () => ({ readBrandDisplayName: mocks.name }));
vi.mock("../../src/repositories/reorder-amazon.repo.js", () => ({
  getBrandSettings: mocks.getSettings, listSellingAccounts: mocks.listAccounts,
  upsertBrandSettings: mocks.saveSettings, upsertSellingAccount: mocks.saveAccount,
}));

it("derives the Amazon display name from Brand identity and ignores a submitted legacy name", async () => {
  mocks.name.mockResolvedValue("Configured brand");
  mocks.getSettings.mockResolvedValue({ brand_display_name: "Old Amazon label" });
  mocks.listAccounts.mockResolvedValue([]);
  expect(await getReorderAmazonSetup(7)).toMatchObject({
    brandName: "Configured brand", settings: { brand_display_name: "Configured brand" },
  });

  mocks.name.mockResolvedValue("Renamed brand");
  mocks.saveSettings.mockImplementation(async input => ({ brand_display_name: input.brandDisplayName }));
  mocks.saveAccount.mockResolvedValue({ id: "seller" });
  const result = await saveReorderAmazonSetup(7, {
    brandDisplayName: "Injected account label",
    brandLogoUrl: "https://example.test/logo.png",
    sellingAccounts: [{ label: "US seller", marketplaceCode: "US", marketplaceDomain: "amazon.com",
      sellerId: "A17MC6HOH9AVE6", storefrontUrl: "https://www.amazon.com/s?me=A17MC6HOH9AVE6" }],
  });
  expect(result.settings.brand_display_name).toBe("Renamed brand");
  expect(mocks.name).toHaveBeenCalledWith(7);
  expect(mocks.saveSettings).toHaveBeenCalledWith(expect.objectContaining({ customerId: 7, brandDisplayName: "Renamed brand" }));
  expect((await getReorderAmazonSetup(7)).settings?.brand_display_name).toBe("Renamed brand");
});
