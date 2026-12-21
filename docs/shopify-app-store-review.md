# Hommio Brand Hub Shopify review

## Listing copy

**App name**

Hommio Brand Hub

**Subtitle**

Bring store products and discounts into Brand Hub

**Description**

Connect your store to its own Hommio Brand Hub workspace. Brand Hub automatically syncs non-draft products when you first connect and refreshes the catalog periodically. You can also refresh selected products manually and choose which discount campaigns to import.

**Features**

- Connect your Shopify store and verify the linked store in Brand Hub.
- Automatically sync non-draft products and refresh selected items.
- Review Shopify discount campaigns and import the campaigns your brand selects.

The first release requests `read_products` and `read_discounts`. The public **Free** plan covers product and discount preview and import, as approved on 2026-12-04. The three Shopify listing and notification email fields have been saved with the contact provided by the owner.

## Reviewer test sequence

Start in your own Shopify test store. Shopify authorization gives you access to a dedicated Brand Hub workspace. You can complete the test without separate Hommio login credentials.

1. Add an active product with a distinctive name and price to your Shopify test store. Install Hommio Brand Hub and approve read access to products and discounts.
2. Check your store's myshopify.com domain and choose **Create workspace**. For repeat visits, go to **Apps → Hommio Brand Hub** in that store's Shopify admin and choose **Open workspace**.
3. Verify the authorized store under **Settings → Integrations → Shopify**. Open **Resources → Products** and find your product after the initial sync.
4. Change the product price in Shopify and save it. In Brand Hub, select **Sync products → Review import**. Check the store domain and select your product, then choose **Confirm import**. Reload Products to verify the new price.
5. To test discounts, create a discount in the same store. Open **Resources → Coupons**, choose **Import coupons → Shopify** and **Refresh from Shopify**. Select your discount and confirm the import. Reload and check **Coupon inventory**.
6. To test a reinstall, uninstall Hommio Brand Hub in Shopify Admin, then install it again in the same store. Review the permissions and choose **Open workspace**. Verify the same store domain and catalog.

## December 16 installation check

The submitted app installed on a fresh development store. Its dedicated workspace showed all 17 non-draft entries from 18 products. A price change from 16.12 to 18.16 persisted after manual import, reload and reopening the app through Shopify. The existing workspace matched all 10 products in its own store. There were zero overlapping IDs or mismatched source domains. The disconnected demo workspace showed zero products. The December 4 shared demo login instructions below are historical.

## December 16 resubmission checks

Shopify saved the revised English listing and reviewer instructions. The app opening from Shopify requires no separate Brand Hub login. The [public privacy policy](https://brandhub.hommio.ai/privacy) describes automatic product sync and selective discount import. The [updated English walkthrough](https://brandhub.hommio.ai/app-review/demo.mp4?v=20261216-birch) is 3 minutes and 10 seconds long and uses actual test screens with English narration and captions. It shows Birch's first connection and Cedar's product and discount workflow. Shopify retained the updated link after a page reload.

Cedar (Hommio Catalog QA 1216) uninstalled successfully and reauthorized in Shopify before returning to workspace 829. After the reinstall sync fix, Cedar Mug changed to $20.16 automatically. Brand Hub matched all 17 non-draft Shopify products by ID. Manual sync updated 17 products and the selected FREESHIPPING2026 discount persisted after a reload. The regression suite passed all 137 tests.

Birch (Hommio Catalog QA Birch) used the same app and created workspace 830. The first sync saved Maple Tray at $23.24. Shopify reported a successful uninstall. During the uninstall test, the price was changed to $24.24 in Shopify. The reinstall required Shopify authorization and returned to workspace 830. The authenticated catalog response contained Maple Tray at $24.24. A read-only comparison matched all 18 non-draft items to their own Shopify catalogs across both workspaces and found no common product IDs. Cedar Mug remained $20.16. Both stores granted only product and discount read access.

The first Birch callback hit a browser network timeout. Relaunching from Shopify reached the Create workspace screen. After reinstall, the authenticated browser catalog request returned the correct product while Chrome waited for static assets. The page later finished loading. In the Birch workspace, Products showed exactly one product, Maple Tray at $24.24. Cedar Mug was absent. Cedar's browser run also showed its correct price after reinstall. The functional check passed. The Birch page exceeded the one-second target on this run. A clean first-open timing was unavailable because the page finished loading between observations.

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
