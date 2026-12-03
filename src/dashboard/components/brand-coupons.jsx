import { readDashboard } from "../lib/page-data.js";
import { WalletSettings } from "./wallet-settings.jsx";
// Coupons for the logged-in FridgeChannel Admin.
// The page opens on this channel's current source. Sync refreshes that source.
// DTC without Toki: open one Shopify coupon to set availability, stock, and points for everyone.
// DTC with Toki: the list is Toki's. Use opens Toki.
// Amazon: Amazon coupons only. No points. The jump is the ASIN.
const { useState: useStateBrandCoupons, useEffect: useEffectBrandCoupons } = React;

function formatCouponWhen(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function BrandCouponsPage({ channel = "dtc" }) {
  const [data, setData] = useStateBrandCoupons(null);
  const [loading, setLoading] = useStateBrandCoupons(true);
  const [saving, setSaving] = useStateBrandCoupons(false);
  const [syncing, setSyncing] = useStateBrandCoupons(false);
  const [error, setError] = useStateBrandCoupons("");
  const [couponId, setCouponId] = useStateBrandCoupons("");
  const [enabled, setEnabled] = useStateBrandCoupons(true);
  const [stock, setStock] = useStateBrandCoupons("");
  const [points, setPoints] = useStateBrandCoupons("");

  const beginEdit = (coupon) => {
    setCouponId(coupon.id);
    setEnabled(coupon.enabled !== false);
    setStock(coupon.stock == null ? "" : String(coupon.stock));
    setPoints(coupon.points == null ? "" : String(coupon.points));
    setError("");
  };

  const loadCoupons = (activeChannel, cancelled) => {
    setLoading(true);
    setError("");
    return readDashboard(`/api/admin/coupons?channel=${encodeURIComponent(activeChannel)}`, { credentials: "same-origin" })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || "Failed to load coupons");
        return body;
      })
      .then((body) => {
        if (cancelled()) return;
        setData(body);
        setCouponId("");
      })
      .catch((err) => {
        if (!cancelled()) setError(err.message || "Failed to load coupons");
      })
      .finally(() => {
        if (!cancelled()) setLoading(false);
      });
  };

  useEffectBrandCoupons(() => {
    let stopped = false;
    setData(null);
    loadCoupons(channel, () => stopped);
    return () => { stopped = true; };
  }, [channel]);

  const saveCoupon = async (event) => {
    event.preventDefault();
    if (saving || !couponId) return;
    const nextStock = Number(stock);
    const nextPoints = Number(points);
    if (stock === "" || !Number.isInteger(nextStock) || nextStock < 0) {
      setError("Enter a stock count that is a whole number, 0 or more.");
      return;
    }
    if (points === "" || !Number.isInteger(nextPoints) || nextPoints < 0) {
      setError("Enter a point cost that is a whole number, 0 or more.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const res = await readDashboard("/api/admin/coupons", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save",
          channel,
          id: couponId,
          enabled,
          stock: nextStock,
          points: nextPoints,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Could not save the coupon");
      setData(body);
      setCouponId("");
    } catch (err) {
      setError(err.message || "Could not save the coupon");
    } finally {
      setSaving(false);
    }
  };

  const syncCoupons = async () => {
    if (syncing) return;
    setSyncing(true);
    setError("");
    try {
      const res = await readDashboard("/api/admin/coupons", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "sync", channel }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Could not sync coupons");
      setData(body);
      setCouponId("");
    } catch (err) {
      setError(err.message || "Could not sync coupons");
    } finally {
      setSyncing(false);
    }
  };

  const view = data && data.channel === channel ? data : null;
  const coupons = view?.coupons || [];
  const editing = view?.pointsSettings
    ? coupons.find((coupon) => coupon.id === couponId) || null
    : null;
  const channelLabel = channel === "amazon" ? "Amazon" : "DTC";
  const description = channel === "amazon"
    ? "Amazon coupons for this channel. There is no point cost. Opening a coupon goes to its ASIN."
    : view?.source === "toki"
      ? "Coupons are shown from Toki. Point costs are not edited here. Use opens the coupon in Toki."
      : "Shopify coupons for DTC. The list is first. Open one coupon to set whether it can be redeemed, how many times, and the points everyone needs.";

  return (
    <main className="admin-content">
      <div
        className="cfg-page brand-inserts-page"
        data-points-settings={view ? (view.pointsSettings ? "true" : "false") : ""}
        data-coupon-source={view?.source || ""}
      >
        {channel === "dtc" && <WalletSettings />}
        <CfgSection
          title="Rewards"
          desc={description}
          action={view ? (
            <button
              type="button"
              className="btn"
              data-coupon-sync=""
              onClick={syncCoupons}
              disabled={syncing || loading}
            >
              {syncing ? "Syncing…" : "Sync"}
            </button>
          ) : null}
        >
          {(loading || !view) && !error && <PageLoading />}
          {error && <p role="alert">{error}</p>}
          {!loading && !error && view && !editing && (
            <>
              <dl className="brand-insert-facts">
                <dt>Channel</dt>
                <dd>{channelLabel}</dd>
                <dt>Source</dt>
                <dd>{view.source === "toki" ? "Toki" : view.source === "amazon" ? "Amazon" : "Shopify"}</dd>
              </dl>
              {coupons.length === 0 ? (
                <p>{channel === "amazon" ? "No Amazon coupons." : "No coupons for this channel."}</p>
              ) : (
                <div className="brand-insert-list" role="list">
                  {coupons.map((coupon) => (
                    <article
                      key={coupon.id}
                      role="listitem"
                      className="brand-list-card is-static"
                      data-coupon-id={coupon.id}
                      data-coupon-channel={coupon.channel}
                      data-coupon-enabled={coupon.enabled ? "true" : "false"}
                      data-coupon-stock={coupon.stock == null ? "" : String(coupon.stock)}
                      data-coupon-points={coupon.points == null ? "" : String(coupon.points)}
                      data-points-editable={coupon.pointsEditable ? "true" : "false"}
                      data-coupon-source={coupon.source}
                      data-promotion-id={coupon.promotionId || ""}
                      data-coupon-schedule={coupon.schedule || ""}
                    >
                      <header className="brand-list-card-head">
                        <h3 className="brand-list-card-title">{coupon.title}</h3>
                        <div className="brand-list-card-actions">
                          {coupon.jump?.kind === "toki" ? (
                            <a href={coupon.jump.href} data-coupon-use="toki">Use in Toki</a>
                          ) : coupon.jump?.kind === "asin" ? (
                            <a href={coupon.jump.href} data-coupon-jump={coupon.jump.asin}>Open ASIN</a>
                          ) : view.source === "shopify" ? (
                            <button
                              type="button"
                              className="btn btn-secondary"
                              data-coupon-edit={coupon.id}
                              onClick={() => beginEdit(coupon)}
                            >
                              Configure
                            </button>
                          ) : null}
                        </div>
                      </header>
                      {view.source === "amazon" ? (
                        <dl className="brand-list-card-facts">
                          <div>
                            <dt>Promotion ID</dt>
                            <dd>{coupon.promotionId || coupon.id}</dd>
                          </div>
                          <div>
                            <dt>Status</dt>
                            <dd>{coupon.status || "—"}</dd>
                          </div>
                          <div>
                            <dt>Schedule</dt>
                            <dd>{coupon.schedule || "—"}</dd>
                          </div>
                          <div>
                            <dt>ASINs</dt>
                            <dd>{(coupon.asins || []).join(", ") || coupon.jump?.asin || "—"}</dd>
                          </div>
                          <div>
                            <dt>Source</dt>
                            <dd>Amazon SP-API</dd>
                          </div>
                        </dl>
                      ) : view.source === "toki" ? (
                        <dl className="brand-list-card-facts">
                          <div>
                            <dt>Status</dt>
                            <dd>{coupon.status || "—"}</dd>
                          </div>
                          <div>
                            <dt>Source</dt>
                            <dd>Toki</dd>
                          </div>
                        </dl>
                      ) : (
                        <dl className="brand-list-card-facts">
                          <div>
                            <dt>Status</dt>
                            <dd>{coupon.enabled ? "Available for redeem" : "Unavailable"}</dd>
                          </div>
                          <div>
                            <dt>Stock</dt>
                            <dd>{coupon.stock == null ? "—" : coupon.stock}</dd>
                          </div>
                          <div>
                            <dt>Starts</dt>
                            <dd>{formatCouponWhen(coupon.startsAt)}</dd>
                          </div>
                          <div>
                            <dt>Ends</dt>
                            <dd>{formatCouponWhen(coupon.endsAt)}</dd>
                          </div>
                          <div>
                            <dt>Points for everyone</dt>
                            <dd>{coupon.points == null ? "Not set" : coupon.points}</dd>
                          </div>
                          <div>
                            <dt>Source</dt>
                            <dd>Shopify</dd>
                          </div>
                        </dl>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </>
          )}
          {!loading && !error && view && editing && (
            <section className="brand-task-panel is-active" data-coupon-editor="">
              <header className="brand-task-panel-head">
                <div>
                  <h3>Configure coupon</h3>
                  <p className="brand-task-lead">
                    Availability, stock, and the points everyone needs. This does not change the synced name or dates.
                  </p>
                </div>
                <button type="button" className="btn btn-secondary" data-coupon-back="" onClick={() => setCouponId("")}>
                  Back to list
                </button>
              </header>
              <form className="brand-recipe-form brand-coupon-form" onSubmit={saveCoupon}>
                <p>{editing.title}</p>
                <label className="brand-check-label" htmlFor="brand-coupon-enabled">
                  <input
                    id="brand-coupon-enabled"
                    type="checkbox"
                    data-coupon-enabled-input=""
                    checked={enabled}
                    onChange={(event) => setEnabled(event.target.checked)}
                  />
                  <span>Available for redeem</span>
                </label>
                <label htmlFor="brand-coupon-stock">
                  Stock
                  <input
                    id="brand-coupon-stock"
                    className="cfg-input"
                    type="number"
                    min="0"
                    step="1"
                    data-coupon-stock-input=""
                    value={stock}
                    onChange={(event) => setStock(event.target.value)}
                  />
                </label>
                <label htmlFor="brand-coupon-points">
                  Points for everyone
                  <input
                    id="brand-coupon-points"
                    className="cfg-input"
                    type="number"
                    min="0"
                    step="1"
                    data-coupon-points-input=""
                    value={points}
                    onChange={(event) => setPoints(event.target.value)}
                  />
                </label>
                <button type="submit" className="btn" data-save-coupon="" disabled={saving}>
                  {saving ? "Saving…" : "Save coupon"}
                </button>
              </form>
            </section>
          )}
        </CfgSection>
      </div>
    </main>
  );
}

window.BrandCouponsPage = BrandCouponsPage;
