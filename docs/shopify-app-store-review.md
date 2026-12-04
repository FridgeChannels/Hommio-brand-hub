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

The first release requests `read_products` and `read_discounts`. The public **Free** plan covers product and discount preview and import, as approved on 2026-12-04. The three Shopify listing and notification email fields have been saved with the contact provided by the owner.

## Reviewer test sequence

1. Use the dedicated Hommio Review Demo account and `hommio-review-demo.myshopify.com`. Start with **Settings → Integrations → Shopify → Connect Shopify**. Confirm the authorization requests product and discount read access.
2. Confirm the displayed Shopify store and Brand Hub workspace. Reopen **Settings → Integrations → Shopify** and verify the store name and connected status.
3. In **Resources → Products**, select **Sync products → Review import**. Verify the named fixture in the preview, import the selected fixture and reload. The selected product remains in the catalog.
4. In **Resources → Coupons**, choose **Import coupons → Shopify → Refresh from Shopify**. Verify and select the named fixture, confirm the import and reload the coupon inventory.
5. Include the original Shopify fixture names and expected imported values. Record these actions in English or with English subtitles. Supply the dedicated test account in the review form.

## Verified development-store fixtures

- Store `hommio-brand-hub-dev.myshopify.com`, workspace Tuft & Paw. Shopify Admin → Apps → Hommio Brand Hub → Open app → Connect to this workspace returned a connected state in Brand Hub. Shopify granted only product and discount read permissions.
- Product `The Collection Snowboard: Liquid`. The selected item remained in Products after a page reload at USD 749.95.
- Discount `FREESHIPPING2026`. The selected Shopify discount appeared in Coupon inventory after import. The Brand Hub inventory was zero and its availability was Unavailable.
- The active Shopify review configuration has two HTTPS OAuth callbacks and subscribes to the three privacy topics. The production route rejected an unsigned request and accepted one signed QA fixture for each topic. The repeated shop notification was deduplicated. QA fixture references were resolved without accessing or deleting merchant or buyer data. Shopify CLI enqueued its own example deliveries, whose receipt is still unconfirmed.
- The [square app icon](shopify-review-assets/app-icon.png) is 1200 × 1200 PNG. The [Shopify App Privacy Policy](shopify-review-assets/privacy.html) covers the authorized import scopes, privacy request handling, and retention criteria for this app.
- After human verification, the English listing copy and reviewer instructions were saved. In Developer Dashboard, the uploaded icon loaded at 1200 × 1200 after a reload. The Partner Dashboard accepted the request to run automated checks and continues to show Draft until submission.
- Shopify confirmed the protected customer data exemption for the app's two read-only scopes. The emergency email and phone fields persisted after a reload. The recent-traffic check for the EC2 address found no Admin API calls that would be blocked. Enabling enforcement redirected to Shopify's separate developer-account verification.
- Following developer-account verification, Shopify reports the allowlist enabled for `18.235.247.207/32`. Original QA still reads Shopify live. The independent Shopify Review Demo store contains synthetic source fixtures, and its dedicated password sign-in returns Brand Hub workspace `827`.
- After approval the EC2 candidate became the Brand Hub production origin. Caddy kept the TapNext routes byte-for-byte and the previous Brand Hub process available for rollback. The candidate keeps each test store tied to its designated workspace and denies a signed launch for an unregistered third store. The reviewer account cannot read the original QA catalog.
- Independent review passed in the browser from Brand Hub **Connect Shopify** and from Shopify Admin **Open app → Connect to this workspace**. Both returned to the dedicated workspace with `hommio-review-demo.myshopify.com` shown as Connected. Shared Supabase returned Shopify API `2026-10` and the exact `read_products` and `read_discounts` scopes. The selected `The Collection Snowboard: Liquid`, `FREESHIPPING2026`, and the second video fixture `CODE_DISCOUNT_BLACKFRIDAY` persisted after reload. Shopify imported discount records displayed zero inventory and Unavailable.
- Browser reload through the first visible nonempty field took 2.10 seconds for Products and 2.23 seconds for Coupons. In-page navigation took 0.81 and 0.06 seconds respectively. Reload still exceeds the project’s one-second target.
- The [public privacy policy](https://brandhub.hommio.ai/privacy) matches the authorized content over HTTPS. The original `/privacy/shopify` URL remains available. Shopify’s form rejected the original path because it contained `shopify`, then accepted `/privacy`.
- Shopify retained the 1600 × 900 feature image and all three desktop screenshots after reload. It retained the [English video walkthrough](https://brandhub.hommio.ai/app-review/demo.mp4) after reload. The video was edited from the actual independent workspace screens. A browser played the 208-second MP4 without sign-in, and an HTTP range request returned 206. Shopify retained the authorized independent reviewer credentials after reload and reported the English listing was checked for common issues. The credentials are confined to Shopify's private testing fields.
- Shopify's initial automated install check reported HTTP 401 for a temporary store. The old production route also rejected valid signed launches for unregistered stores. The updated production route starts Shopify OAuth for signed launches and completes validated review-mode OAuth without retaining credentials or reading store data for an unregistered shop. Existing registered workspaces still use the same binding confirmation. A production signature check returned 302 to Shopify, and a browser reinstalled the independent review connection and read back Connected.
- On December 4, 2026, Shopify passed the rerun of its automated checks. The app requirements were reviewed, and Shopify accepted the public review submission. Reloading the Partner Dashboard showed **Submitted** and **We're assigning a reviewer to your submission**. Store publication and general merchant/workspace activation remain subject to review and release.
- Shopify coupon reads use the API version saved on the verified connection. The EC2 deployment returned `FREESHIPPING2026` in the Shopify preview and disabled Shopify code generation for the read-only grant.
- The owner has a separate Hommio Merchant QA workspace (`828`) and `hommio-merchant-qa.myshopify.com`. The EC2 runtime uses the submitted app for this pair and both earlier pairs. `SHOPIFY_MERCHANT_QA_BRAND_ID` and `SHOPIFY_MERCHANT_QA_SHOP_DOMAIN` designate the third pair. The owner’s test login reached Shopify’s real installation screen with read permissions for products and discounts. The store remains available for the owner to install. The Shopify reviewer continues to use workspace `827`.

## Conditions before submission

- Verify the Partner organization identity and complete its App Store registration.
- Verify the public app launch, OAuth and all three privacy webhook deliveries over HTTPS. Complete a privacy export and erasure exercise for data sourced from the review app. See [the schema and operator procedure](hommio-schema.md).
- Activate the configuration in `shopify.app.hommio-review.toml` only after its routes and matching credentials are deployed and verified. Before review, remove loopback redirects from the submitted configuration.
- Provide the public privacy policy, support contact, emergency developer contacts, approved pricing, square 1200×1200 icon, completed reviewer account and real screenshots/recording. Confirm merchant data access and submitted feature claims against the exercised app.

## Reviewer media to capture

Use a workspace and development store approved for use in the listing. Keep real merchant identities, account details, tokens, and sign-in credentials out of public materials. Capture three distinct desktop views and one 1600 × 900 feature image from the actual app. Use the product selection, coupon inventory and connected-store views. Record the review sequence in English from installation through both persisted imports. Make the review video playable over HTTPS without sign-in.
