# Hommio Brand Hub Shopify review

## Listing copy

**App name**

Hommio Brand Hub

**Subtitle**

Bring store products and discounts into Brand Hub

**Description**

Hommio Brand Hub lets your team connect its Shopify store and review products and discount campaigns before importing them. Select the products and discount campaigns you want to maintain in Brand Hub. Use the imported catalog and offers to manage the content your brand shares through Hommio.

**Features**

- Connect your Shopify store and verify the linked store in Brand Hub.
- Preview Shopify products and choose which items to import.
- Review Shopify discount campaigns and import the campaigns your brand selects.

Publish this listing only after the listed actions work on the development store. The proposed scopes are `read_products` and `read_discounts`. Pricing and any relationship between the Shopify app and separately billed Hommio services need an explicit decision before submission.

## Reviewer test sequence

1. Install from Shopify with the development store chosen for the review. The first screen is Shopify's authorization. Confirm the requested access covers products and discounts.
2. After authorizing, sign in to the dedicated reviewer Brand Hub account. Confirm the displayed Shopify store and Brand Hub workspace. Reopen **Settings → Integrations → Shopify** and verify the store name and connected status.
3. In **Resources → Products**, select **Sync products → Review import**. Verify the named fixture in the preview, import the selected fixture and reload. The selected product remains in the catalog.
4. In **Resources → Coupons**, choose **Import coupons → Shopify → Refresh from Shopify**. Verify and select the named fixture, confirm the import and reload the coupon inventory.
5. Include the original Shopify fixture names and expected imported values. Record these actions in English or with English subtitles. Supply the dedicated test account in the review form.

## Conditions before submission

- Verify the Partner organization identity and complete its App Store registration.
- Verify the public app launch, OAuth and all three privacy webhook deliveries over HTTPS. Complete a privacy export and erasure exercise for data sourced from the review app. See [the schema and operator procedure](hommio-schema.md).
- Activate the configuration in `shopify.app.hommio-review.toml` only after its routes and matching credentials are deployed and verified. Before review, remove loopback redirects from the submitted configuration.
- Provide the public privacy policy, support contact, emergency developer contacts, approved pricing, square 1200×1200 icon, completed reviewer account and real screenshots/recording. Confirm merchant data access and submitted feature claims against the exercised app.
