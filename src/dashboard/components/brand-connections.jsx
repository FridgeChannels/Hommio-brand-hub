import { readDashboard } from "../lib/page-data.js";
// Connections for the logged-in Hommio Admin.
// Shopify and Klaviyo stay on their existing settings pages.
// Toki becomes Connected only after a probe accepts the pasted API key.
const { useState: useStateBrandConnections, useEffect: useEffectBrandConnections } = React;

function BrandConnectionsPage({ section = "settings-connections", channel = "dtc", shopifyReady = false, klaviyoReady = false, amazonReady = null, onTokiConnected }) {
  const [data, setData] = useStateBrandConnections(null);
  const [loading, setLoading] = useStateBrandConnections(true);
  const [error, setError] = useStateBrandConnections("");
  const [tokiKey, setTokiKey] = useStateBrandConnections("");
  const [busy, setBusy] = useStateBrandConnections("");
  const [storeStatus, setStoreStatus] = useStateBrandConnections(null);

  const loadConnections = (cancelled) => {
    setLoading(true);
    setError("");
    return readDashboard("/api/admin/connections", { credentials: "same-origin" })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || "Failed to load connections");
        return body;
      })
      .then((body) => {
        if (cancelled()) return;
        setData(body);
        if (onTokiConnected) onTokiConnected(Boolean(body.toki && body.toki.connected));
      })
      .catch((err) => {
        if (!cancelled()) setError(err.message || "Failed to load connections");
      })
      .finally(() => {
        if (!cancelled()) setLoading(false);
      });
  };

  useEffectBrandConnections(() => {
    if (channel === "amazon") return;
    let stopped = false;
    loadConnections(() => stopped);
    readDashboard("/api/brand-config?view=integrations", { credentials: "same-origin" })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || "Failed to load store status");
        return body;
      })
      .then((body) => {
        if (stopped) return;
        const shopify = body && body.shopify;
        const klaviyo = body && body.klaviyo;
        setStoreStatus({
          shopify: Boolean(shopify && shopify.hasAccessToken && shopify.shopDomain),
          klaviyo: Boolean(klaviyo && klaviyo.hasOAuthToken),
        });
      })
      .catch(() => {
        if (!stopped) {
          setStoreStatus({ shopify: Boolean(shopifyReady), klaviyo: Boolean(klaviyoReady) });
        }
      });
    return () => { stopped = true; };
  }, [channel]);

  const submit = async (action, extra) => {
    if (busy) return;
    setBusy(action);
    setError("");
    try {
      const res = await readDashboard("/api/admin/connections", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...extra }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Could not update the connection");
      setData(body);
      if (onTokiConnected) onTokiConnected(Boolean(body.toki && body.toki.connected));
      if (action === "connect-toki" && body.toki && body.toki.connected) setTokiKey("");
    } catch (err) {
      setError(err.message || "Could not update the connection");
    } finally {
      setBusy("");
    }
  };

  const statusLabel = (connected) => (connected ? "Connected" : "Not connected");
  const storeLabel = (value) => (storeStatus ? statusLabel(value) : "Checking…");

  const tokiForm = (
    <article
      className="brand-list-card is-static"
      data-connection="toki"
      data-connected={data && data.toki && data.toki.connected ? "true" : "false"}
      data-connection-error={data && data.toki && data.toki.error ? data.toki.error : ""}
    >
      <header className="brand-list-card-head">
        <h3 className="brand-list-card-title">Toki</h3>
        {data && data.toki && data.toki.connected && (
          <button
            className="btn"
            type="button"
            data-disconnect-toki=""
            disabled={busy === "disconnect-toki"}
            onClick={() => submit("disconnect-toki")}
          >
            {busy === "disconnect-toki" ? "Disconnecting…" : "Disconnect"}
          </button>
        )}
      </header>
      <dl className="brand-list-card-facts">
        <div>
          <dt>Status</dt>
          <dd>{statusLabel(Boolean(data && data.toki && data.toki.connected))}</dd>
        </div>
        <div>
          <dt>Used for</dt>
          <dd>DTC points and coupon redemption</dd>
        </div>
      </dl>
      <p className="cfg-hint">Points and coupons follow Toki after this connection is accepted. Amazon does not use Toki points.</p>
      {data && data.toki && data.toki.error && <p role="alert">{data.toki.error}</p>}
      {!(data && data.toki && data.toki.connected) && (
        <form
          className="brand-campaign-form"
          onSubmit={(event) => {
            event.preventDefault();
            submit("connect-toki", { apiKey: tokiKey });
          }}
        >
          <label className="cfg-field">
            <span className="cfg-label">API key</span>
            <input
              className="cfg-input"
              type="password"
              name="toki-api-key"
              autoComplete="off"
              data-toki-api-key=""
              value={tokiKey}
              onChange={(event) => setTokiKey(event.target.value)}
            />
          </label>
          <div className="cfg-actions">
            <button className="btn primary" type="submit" data-connect-toki="" disabled={busy === "connect-toki"}>
              {busy === "connect-toki" ? "Checking…" : "Check connection"}
            </button>
          </div>
        </form>
      )}
    </article>
  );

  if (channel === "amazon") {
    return (
      <div className="cfg-page brand-inserts-page">
        <CfgSection
          title="Integrations"
          desc="This channel connects Amazon."
        >
          <div className="brand-insert-list">
            <article className="brand-list-card is-static" data-connection="amazon" data-connected={typeof amazonReady === "boolean" ? String(amazonReady) : ""}>
              <header className="brand-list-card-head">
                <h3 className="brand-list-card-title">Amazon</h3>
                <a href="/reorder/settings/amazon">Open Amazon setup</a>
              </header>
              <dl className="brand-list-card-facts">
                <div>
                  <dt>Status</dt>
                  <dd>{amazonReady === null ? "Checking…" : amazonReady === "unknown" ? "Unavailable" : statusLabel(amazonReady)}</dd>
                </div>
                <div>
                  <dt>Used for</dt>
                  <dd>Amazon catalog and coupons</dd>
                </div>
              </dl>
            </article>
          </div>
        </CfgSection>
      </div>
    );
  }

  if (section === "toki") {
    return (
      <div className="cfg-page brand-inserts-page">
        <CfgSection
          title="Toki"
          desc="Paste a Toki API key. Connected appears only after Hommio accepts the key."
        >
          {loading && !data && <PageLoading />}
          {error && <p role="alert">{error}</p>}
          {data && <div className="brand-insert-list">{tokiForm}</div>}
        </CfgSection>
      </div>
    );
  }

  return (
    <div className="cfg-page brand-inserts-page">
      <CfgSection
        title="Integrations"
        desc="Shopify, Klaviyo, and Toki each have a settings page. Connected appears only after Hommio accepts the connection."
      >
        {loading && !data && <PageLoading />}
        {error && <p role="alert">{error}</p>}
        {data && (
          <div className="brand-insert-list">
            <article className="brand-list-card is-static" data-connection="shopify" data-connected={storeStatus ? (storeStatus.shopify ? "true" : "false") : ""}>
              <header className="brand-list-card-head">
                <h3 className="brand-list-card-title">Shopify</h3>
                <a href="/brand-config?section=shopify">Open Shopify settings</a>
              </header>
              <dl className="brand-list-card-facts">
                <div>
                  <dt>Status</dt>
                  <dd>{storeLabel(storeStatus && storeStatus.shopify)}</dd>
                </div>
                <div>
                  <dt>Used for</dt>
                  <dd>DTC catalog and coupons</dd>
                </div>
              </dl>
            </article>
            <article className="brand-list-card is-static" data-connection="klaviyo" data-connected={storeStatus ? (storeStatus.klaviyo ? "true" : "false") : ""}>
              <header className="brand-list-card-head">
                <h3 className="brand-list-card-title">Klaviyo</h3>
                <a href="/brand-config?section=klaviyo">Open Klaviyo settings</a>
              </header>
              <dl className="brand-list-card-facts">
                <div>
                  <dt>Status</dt>
                  <dd>{storeLabel(storeStatus && storeStatus.klaviyo)}</dd>
                </div>
                <div>
                  <dt>Used for</dt>
                  <dd>Audience events and dimensions</dd>
                </div>
              </dl>
            </article>
            <article className="brand-list-card is-static" data-connection="toki" data-connected={data.toki && data.toki.connected ? "true" : "false"}>
              <header className="brand-list-card-head">
                <h3 className="brand-list-card-title">Toki</h3>
                <a href="/brand-config?section=toki">Open Toki settings</a>
              </header>
              <dl className="brand-list-card-facts">
                <div>
                  <dt>Status</dt>
                  <dd>{statusLabel(Boolean(data.toki && data.toki.connected))}</dd>
                </div>
                <div>
                  <dt>Used for</dt>
                  <dd>DTC points and coupon redemption</dd>
                </div>
              </dl>
            </article>
          </div>
        )}
      </CfgSection>
    </div>
  );
}

window.BrandConnectionsPage = BrandConnectionsPage;
