import { readDashboard } from "../lib/page-data.js";
// Boxes for the logged-in FridgeChannel Admin. Brands can view capacity. Hommio changes it.
const { useState: useStateBrandBatches, useEffect: useEffectBrandBatches } = React;

function BrandBatchesPage({ channel = "dtc", onLoaded }) {
  const [data, setData] = useStateBrandBatches(null);
  const [loading, setLoading] = useStateBrandBatches(true);
  const [error, setError] = useStateBrandBatches("");
  const [openBoxId, setOpenBoxId] = useStateBrandBatches(null);
  const [snQuery, setSnQuery] = useStateBrandBatches("");
  const [snResult, setSnResult] = useStateBrandBatches(null);
  const [snError, setSnError] = useStateBrandBatches("");
  const focusOrder = new URLSearchParams(window.location.search).get("order");

  useEffectBrandBatches(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    readDashboard(`/api/admin/batches?channel=${encodeURIComponent(channel)}`, { credentials: "same-origin" })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || "Failed to load batches");
        return body;
      })
      .then((body) => {
        if (cancelled) return;
        setData(body);
        const focused = body.orders?.find((order) => order.id === focusOrder);
        setOpenBoxId(focused?.boxes?.[0]?.id || null);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || "Failed to load batches");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
        onLoaded?.(true);
      });
    return () => { cancelled = true; };
  }, [channel, focusOrder]);

  const lookupSn = async (event) => {
    event.preventDefault();
    const sn = snQuery.trim();
    if (!sn) return;
    setSnError("");
    setSnResult(null);
    try {
      const res = await readDashboard(`/api/admin/batches/sn?sn=${encodeURIComponent(sn)}`, { credentials: "same-origin" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Lookup failed");
      setSnResult(body);
      setOpenBoxId(body.boxId);
    } catch (err) {
      setSnError(err.message === "SN 必须对应唯一箱子" || err.message === "找不到箱子"
        ? "That serial number does not belong to one box."
        : (err.message || "Lookup failed"));
    }
  };

  const channelLabel = channel === "amazon" ? "Amazon" : "DTC";
  const orders = data?.orders || [];

  return (
    <main className="admin-content">
      <div className="cfg-page brand-inserts-page">
        <CfgSection
          title="Batches"
          desc={`${channelLabel} boxes for this brand. Each box keeps its own capacity. Brands can view it.`}
        >
          {loading && <PageLoading />}
          {error && <p role="alert">{error}</p>}
          {!loading && !error && data && (
            <>
              <p className="brand-default-capacity">
                Brand default capacity
                {" "}
                <strong data-default-capacity={data.defaultCapacity}>{data.defaultCapacity}</strong>
              </p>
              <form className="brand-sn-lookup" onSubmit={lookupSn}>
                <label>
                  Look up SN
                  <input
                    className="cfg-input mono"
                    data-sn-lookup=""
                    value={snQuery}
                    onChange={(event) => setSnQuery(event.target.value)}
                    placeholder="SN-A1"
                    autoComplete="off"
                  />
                </label>
                <button type="submit" className="btn">Look up</button>
              </form>
              {snError && <p role="alert">{snError}</p>}
              {snResult && (
                <div className="brand-sn-result" data-sn-result={snResult.sn}>
                  <p>
                    {snResult.sn} is in box <strong data-sn-box={snResult.boxId}>{snResult.boxId}</strong>
                    {" "}on order <strong data-sn-order={snResult.orderId}>{snResult.orderId}</strong>.
                  </p>
                  <ul className="brand-sn-list">
                    {snResult.sns.map((sn) => <li key={`found-${sn}`} data-sn={sn}>{sn}</li>)}
                  </ul>
                </div>
              )}
              {orders.map((order) => (
                <section
                  key={order.id}
                  className={`brand-order-boxes${order.id === focusOrder ? " is-focused" : ""}`}
                  data-order-boxes={order.id}
                >
                  <h3>Order {order.id}</h3>
                  {order.boxes.length === 0 && <p>No boxes on this order yet.</p>}
                  <div className="brand-insert-list" role="list">
                    {order.boxes.map((box) => (
                      <article key={box.id} className="brand-list-card is-static" role="listitem" data-box-id={box.id}>
                        <header className="brand-list-card-head">
                          <h3 className="brand-list-card-title">Box {box.id}</h3>
                          <button type="button" className="btn" onClick={() => setOpenBoxId(openBoxId === box.id ? "" : box.id)}>
                            {openBoxId === box.id ? "Hide SNs" : "Show SNs"}
                          </button>
                        </header>
                        <dl className="brand-list-card-facts">
                          <div>
                            <dt>Capacity</dt>
                            <dd data-box-capacity={box.capacity}>{box.capacity}</dd>
                          </div>
                          <div>
                            <dt>Serial numbers</dt>
                            <dd data-box-sn-count={box.sns.length}>{box.sns.length}</dd>
                          </div>
                          <div>
                            <dt>Order</dt>
                            <dd>{order.id}</dd>
                          </div>
                          <div>
                            <dt>Fill</dt>
                            <dd>{box.capacity > 0 ? `${box.sns.length}/${box.capacity}` : box.sns.length}</dd>
                          </div>
                        </dl>
                        {openBoxId === box.id && (
                          box.sns.length > 0 ? (
                            <ul className="brand-sn-list">
                              {box.sns.map((sn) => <li key={sn} data-sn={sn}>{sn}</li>)}
                            </ul>
                          ) : (
                            <p>No serial numbers in this box.</p>
                          )
                        )}
                      </article>
                    ))}
                  </div>
                </section>
              ))}
            </>
          )}
        </CfgSection>
      </div>
    </main>
  );
}

window.BrandBatchesPage = BrandBatchesPage;
