// Orders for the logged-in FridgeChannel Admin. Channel comes from AdminApp.
// Quantity and price are fixed at purchase.
const { useState: useStateBrandOrders, useEffect: useEffectBrandOrders } = React;

const BRAND_ORDER_STAGE_LABELS = {
  design_in_progress: "Design In Progress",
  awaiting_design_approval: "Awaiting Design Approval",
  design_approved: "Design Approved",
  production: "Production",
  quality_check: "Quality Check",
  ready_to_ship: "Ready To Ship",
  shipped: "Shipped",
  delivered: "Delivered",
  completed: "Completed",
};

function brandOrderStageLabel(stage) {
  return BRAND_ORDER_STAGE_LABELS[stage] || String(stage || "Unknown").replaceAll("_", " ");
}

function brandOrderMoney(amount) {
  const value = Number(amount);
  if (!Number.isFinite(value)) return String(amount ?? "—");
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(value);
}

function BrandOrdersPage({ channel = "dtc", onLoaded, onOpenBatches }) {
  const [data, setData] = useStateBrandOrders(null);
  const [selectedId, setSelectedId] = useStateBrandOrders(null);
  const [loading, setLoading] = useStateBrandOrders(true);
  const [error, setError] = useStateBrandOrders("");

  useEffectBrandOrders(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    fetch(`/api/admin/orders?channel=${encodeURIComponent(channel)}`, { credentials: "same-origin" })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || "Failed to load orders");
        return body;
      })
      .then((body) => {
        if (cancelled) return;
        setData(body);
        setSelectedId((current) => (
          body.orders?.some((order) => order.id === current) ? current : null
        ));
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || "Failed to load orders");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
        onLoaded?.(true);
      });
    return () => { cancelled = true; };
  }, [channel, onLoaded]);

  const channelLabel = channel === "amazon" ? "Amazon" : "DTC";
  const orders = data?.orders || [];
  const selected = orders.find((order) => order.id === selectedId) || null;

  return (
    <main className="admin-content">
      <div className="cfg-page brand-inserts-page">
        <CfgSection
          title="Orders"
          desc={`${channelLabel} orders for this brand. Quantity and price stay as purchased.`}
        >
          {loading && <PageLoading />}
          {error && <p role="alert">{error}</p>}
          {!loading && !error && orders.length === 0 && (
            <p>No orders for {channelLabel}.</p>
          )}
          {!loading && !error && orders.length > 0 && (
            <div className="brand-insert-list" role="list">
              {orders.map((order) => (
                <button
                  key={order.id}
                  type="button"
                  className={`brand-list-card${order.id === selectedId ? " is-selected" : ""}`}
                  role="listitem"
                  data-order-id={order.id}
                  onClick={() => setSelectedId(order.id)}
                >
                  <header className="brand-list-card-head">
                    <strong className="brand-list-card-title">Order {order.id}</strong>
                    <span>{order.id === selectedId ? "Selected" : "View"}</span>
                  </header>
                  <dl className="brand-list-card-facts">
                    <div>
                      <dt>Stage</dt>
                      <dd data-list-stage={order.stage}>{brandOrderStageLabel(order.stage)}</dd>
                    </div>
                    <div>
                      <dt>Quantity</dt>
                      <dd data-list-quantity={order.quantity}>{order.quantity} units</dd>
                    </div>
                    <div>
                      <dt>Amount</dt>
                      <dd data-list-amount={order.amount}>{brandOrderMoney(order.amount)}</dd>
                    </div>
                    <div>
                      <dt>Shipping</dt>
                      <dd>{order.shipping || "—"}</dd>
                    </div>
                    <div>
                      <dt>Template</dt>
                      <dd>{order.template || "—"}</dd>
                    </div>
                    <div>
                      <dt>Modules</dt>
                      <dd>{(order.modules || []).join(", ") || "—"}</dd>
                    </div>
                  </dl>
                </button>
              ))}
            </div>
          )}
          {selected && (
            <article className="brand-order-detail" data-order-detail={selected.id}>
              <header className="brand-order-detail-head">
                <h3>Order {selected.id}</h3>
                <button
                  type="button"
                  className="btn"
                  data-view-boxes={selected.id}
                  onClick={() => onOpenBatches?.(selected.id)}
                >
                  View boxes
                </button>
              </header>
              <dl className="brand-insert-facts">
                <dt>Quantity</dt>
                <dd data-order-quantity={selected.quantity}>{selected.quantity}</dd>
                <dt>Amount</dt>
                <dd data-order-amount={selected.amount}>{brandOrderMoney(selected.amount)}</dd>
                <dt>Purchased modules</dt>
                <dd data-purchased-modules={(selected.modules || []).join(", ")}>
                  {(selected.modules || []).join(", ") || "—"}
                </dd>
                <dt>Product template</dt>
                <dd data-product-template={selected.template}>{selected.template}</dd>
                <dt>Shipping</dt>
                <dd data-shipping={selected.shipping}>{selected.shipping}</dd>
                <dt>Fulfillment stage</dt>
                <dd data-fulfillment-stage={selected.stage}>{brandOrderStageLabel(selected.stage)}</dd>
              </dl>
              <section className="brand-order-designs-section">
                <h4>Design</h4>
                {selected.designs?.length ? (
                  <div className="brand-order-designs">
                    {selected.designs.map((design) => (
                      <figure key={design.side} data-design-side={design.side}>
                        <img
                          src={design.imageUrl}
                          alt={design.side === "front" ? "Front design" : "Back design"}
                        />
                        <figcaption>{design.side === "front" ? "Front" : "Back"}</figcaption>
                      </figure>
                    ))}
                  </div>
                ) : (
                  <p data-design-locked="false">Design images are available after Design Lock.</p>
                )}
              </section>
            </article>
          )}
        </CfgSection>
      </div>
    </main>
  );
}

window.BrandOrdersPage = BrandOrdersPage;
