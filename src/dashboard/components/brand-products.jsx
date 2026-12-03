import { readDashboard } from "../lib/page-data.js";
import { FeaturedProductList } from "./featured-product-list.jsx";
import { PublicStorefrontSetting } from "./public-storefront-setting.jsx";
// Products for the logged-in FridgeChannel Admin.
// DTC lists Shopify products and can refresh now. Tags are Shopify tags.
// Amazon lists authorized product info. The tag line is openTracking: read-only.
const { useState: useStateBrandProducts, useEffect: useEffectBrandProducts } = React;

function BrandProductsPage({ channel = "dtc" }) {
  const [data, setData] = useStateBrandProducts(null);
  const [loading, setLoading] = useStateBrandProducts(true);
  const [refreshing, setRefreshing] = useStateBrandProducts(false);
  const [error, setError] = useStateBrandProducts("");

  const loadProducts = (activeChannel, cancelled) => {
    setLoading(true);
    setError("");
    return readDashboard(`/api/admin/products?channel=${encodeURIComponent(activeChannel)}`, { credentials: "same-origin" })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || "Failed to load products");
        return body;
      })
      .then((body) => {
        if (!cancelled()) setData(body);
      })
      .catch((err) => {
        if (!cancelled()) setError(err.message || "Failed to load products");
      })
      .finally(() => {
        if (!cancelled()) setLoading(false);
      });
  };

  useEffectBrandProducts(() => {
    let stopped = false;
    setData(null);
    loadProducts(channel, () => stopped);
    return () => { stopped = true; };
  }, [channel]);

  const refreshFromShopify = async () => {
    if (channel !== "dtc" || refreshing) return;
    setRefreshing(true);
    setError("");
    try {
      const res = await readDashboard("/api/admin/products", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "refresh", channel }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Could not refresh products");
      setData(body);
    } catch (err) {
      setError(err.message || "Could not refresh products");
    } finally {
      setRefreshing(false);
    }
  };

  const channelLabel = channel === "amazon" ? "Amazon" : "DTC";
  const view = data && data.channel === channel ? data : null;
  const trackingLabel = view?.tracking?.label || (channel === "amazon" ? "Attribution tag" : "UTM");
  const products = view?.products || [];
  const showRefresh = channel === "dtc" && (!view || view.manualRefresh !== false);

  return (
    <main className="admin-content">
      <div className="cfg-page brand-inserts-page" data-product-source={view?.source || ""}>
        <FeaturedProductList key={channel} channel={channel}/>
        {channel === "dtc" && <PublicStorefrontSetting/>}
        <CfgSection
          title="Products"
          desc={channel === "amazon"
            ? "Products from the brand's authorized Amazon catalog. Jump links include the Attribution tag configured by Hommio."
            : "Shopify products for DTC. Tags come from Shopify product tags. Refresh to add products that are in Shopify and not in Hommio yet."}
          action={showRefresh ? (
            <button
              type="button"
              className="btn"
              data-product-refresh
              onClick={refreshFromShopify}
              disabled={refreshing || loading}
            >
              {refreshing ? "Refreshing…" : "Refresh from Shopify"}
            </button>
          ) : null}
        >
          {(loading || !view) && !error && <PageLoading />}
          {error && <p role="alert">{error}</p>}
          {!loading && !error && view && (
            <>
              <dl className="brand-insert-facts" data-tracking-editable="false" data-tracking-channel={channel}>
                <dt>{trackingLabel}</dt>
                <dd data-tracking-value={view.tracking?.value || ""}>{view.tracking?.value || "—"}</dd>
                <dt>Channel</dt>
                <dd>{channelLabel}</dd>
              </dl>
              {products.length === 0 ? (
                <p>{channel === "amazon" ? "No authorized Amazon products." : "No Shopify products yet."}</p>
              ) : (
                <div className="brand-insert-list" role="list">
                  {products.map((product) => (
                    <article
                      key={product.id}
                      role="listitem"
                      className="brand-list-card is-static"
                      data-product-id={product.id}
                      data-product-source={product.source || view?.source || ""}
                      data-product-tags={(product.tags || []).join(",")}
                      data-product-type={product.productType || ""}
                      data-product-asin={product.asin || ""}
                    >
                      <header className="brand-list-card-head">
                        <h3 className="brand-list-card-title">{product.title}</h3>
                        <a href={product.jumpUrl} data-product-jump={product.jumpUrl}>Open product</a>
                      </header>
                      {channel === "amazon" ? (
                        <dl className="brand-list-card-facts">
                          <div>
                            <dt>ASIN</dt>
                            <dd>{product.asin || "—"}</dd>
                          </div>
                          <div>
                            <dt>Brand</dt>
                            <dd>{product.brand || "—"}</dd>
                          </div>
                          <div>
                            <dt>Product types</dt>
                            <dd>{(product.productTypes || []).join(", ") || "—"}</dd>
                          </div>
                          <div>
                            <dt>Classifications</dt>
                            <dd>{(product.classifications || []).join(", ") || "—"}</dd>
                          </div>
                          <div>
                            <dt>Jump</dt>
                            <dd>{product.jumpUrl || "—"}</dd>
                          </div>
                        </dl>
                      ) : (
                        <dl className="brand-list-card-facts">
                          <div>
                            <dt>Product ID</dt>
                            <dd>{product.id}</dd>
                          </div>
                          <div>
                            <dt>Handle</dt>
                            <dd>{product.handle || "—"}</dd>
                          </div>
                          <div>
                            <dt>Tags</dt>
                            <dd>{(product.tags || []).length > 0 ? (product.tags || []).join(", ") : "No tags"}</dd>
                          </div>
                          <div>
                            <dt>Product type</dt>
                            <dd>{product.productType || "—"}</dd>
                          </div>
                          <div>
                            <dt>Vendor</dt>
                            <dd>{product.vendor || "—"}</dd>
                          </div>
                          <div>
                            <dt>Status</dt>
                            <dd>{product.status || "—"}</dd>
                          </div>
                          <div>
                            <dt>Price</dt>
                            <dd>{product.price || "—"}</dd>
                          </div>
                          <div>
                            <dt>Jump</dt>
                            <dd>{product.jumpUrl || "—"}</dd>
                          </div>
                        </dl>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </>
          )}
        </CfgSection>
      </div>
    </main>
  );
}

window.BrandProductsPage = BrandProductsPage;
