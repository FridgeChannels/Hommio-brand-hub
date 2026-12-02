import { readDashboard } from "../lib/page-data.js";
// Membership for the logged-in FridgeChannel Admin. DTC only.
// Tiers, the membership card, and benefits stay inside Toki's published wallet.
const { useState: useStateBrandMembership, useEffect: useEffectBrandMembership } = React;
const TOKI_WALLET_ROOT_ID = "toki-shopify-integration-embed-wallet-v2-root";
const TOKI_WALLET_SETTINGS_ID = "toki-shopify-integration-embed-wallet-v2-settings";
const TOKI_STOREFRONT_CONFIG_URL = "https://api.buildwithtoki.com/integrations/shopify/config";

function brandMembershipFromConsole(body) {
  if (!body || body.membership == null) return null;
  if (body.membership.source === "toki") {
    return {
      channel: "dtc",
      shopifyLogin: false,
      source: "toki",
      tier: null,
      badges: [],
      consumer: body.membership.consumer,
    };
  }
  return { channel: "dtc", shopifyLogin: true, source: null, tier: null, badges: [], consumer: null };
}

function BrandMembershipPage({ channel = "dtc", view }) {
  const hasView = view !== undefined;
  const [data, setData] = useStateBrandMembership(hasView ? view : undefined);
  const [loading, setLoading] = useStateBrandMembership(!hasView && channel !== "amazon");
  const [error, setError] = useStateBrandMembership("");
  const [shopDomain, setShopDomain] = useStateBrandMembership("");
  const [designId, setDesignId] = useStateBrandMembership("");
  const [saving, setSaving] = useStateBrandMembership(false);

  const apply = (next) => {
    setData(next);
    setShopDomain(next?.consumer?.shopDomain || "");
    setDesignId(next?.consumer?.designId || "");
  };

  useEffectBrandMembership(() => {
    if (channel === "amazon") {
      setData(null);
      setLoading(false);
      setError("");
      return undefined;
    }
    if (view !== undefined) {
      apply(view);
      setLoading(false);
      setError("");
      return undefined;
    }
    let cancelled = false;
    setLoading(true);
    setError("");
    readDashboard(`/api/brand-console?channel=${encodeURIComponent(channel)}&view=membership`, { credentials: "same-origin" })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || "Failed to load membership");
        return body;
      })
      .then((body) => {
        if (!cancelled) apply(brandMembershipFromConsole(body));
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || "Failed to load membership");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [channel, view]);

  const saveMount = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      const res = await readDashboard("/api/brand-console?view=membership", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "set-membership-mount",
          channel,
          shopDomain,
          designId: designId.trim() || null,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Could not save the wallet");
      apply(brandMembershipFromConsole(body));
    } catch (err) {
      setError(err.message || "Could not save the wallet");
    } finally {
      setSaving(false);
    }
  };

  if (channel === "amazon") {
    return (
      <main className="admin-content">
        <div className="cfg-page brand-inserts-page">
          <CfgSection title="Membership" desc="Membership belongs to DTC rewards.">
            <p data-membership-available="false">Membership is not available for Amazon.</p>
          </CfgSection>
        </div>
      </main>
    );
  }

  const screen = data;
  const toki = screen?.source === "toki";
  const consumer = screen?.consumer;

  return (
    <main className="admin-content">
      <div className="cfg-page brand-inserts-page">
        <CfgSection
          title="Membership"
          desc={toki
            ? "The card shows Toki's published wallet. Tiers, the membership card, and benefits stay in Toki."
            : "Connect Toki before configuring membership."}
        >
          {loading && <PageLoading />}
          {error && <p role="alert">{error}</p>}
          {!loading && !error && data === null && <p>Membership is not available for this channel.</p>}
          {!loading && !error && screen && toki && consumer && (
            <>
              <p data-membership-source="toki">Membership lives in Toki.</p>
              <form onSubmit={saveMount}>
                <label>
                  Shopify domain
                  <input
                    data-membership-shop
                    value={shopDomain}
                    onChange={(event) => setShopDomain(event.target.value)}
                    placeholder="brand.myshopify.com"
                  />
                </label>
                <label>
                  Published Design ID
                  <input
                    data-membership-design
                    value={designId}
                    onChange={(event) => setDesignId(event.target.value)}
                    placeholder="From Toki Design"
                  />
                </label>
                <button type="submit" disabled={saving}>Save wallet</button>
              </form>
              <p data-membership-root={consumer.rootId}>{consumer.rootId || TOKI_WALLET_ROOT_ID}</p>
              <p data-membership-settings={consumer.settingsId}>{consumer.settingsId || TOKI_WALLET_SETTINGS_ID}</p>
              <p data-membership-config={consumer.configUrl}>{consumer.configUrl || TOKI_STOREFRONT_CONFIG_URL}</p>
              <p data-membership-header={consumer.configHeader}>{consumer.configHeader}</p>
            </>
          )}
          {!loading && !error && screen && !toki && (
            <>
              <p data-membership-source="shopify">Connect Toki before configuring membership. Until Toki is connected, customers sign in with Shopify. This brand has no Hommio membership program.</p>
              <a className="btn primary" href="/brand-config?section=settings-connections" data-membership-connect="toki">Connect Toki</a>
            </>
          )}
        </CfgSection>
      </div>
    </main>
  );
}

window.BrandMembershipPage = BrandMembershipPage;
