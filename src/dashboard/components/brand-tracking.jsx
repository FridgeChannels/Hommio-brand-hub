import { readDashboard } from "../lib/page-data.js";
// Tracking for the logged-in FridgeChannel Admin. Brands can view the tag. Hommio sets it.
const { useState: useStateBrandTracking, useEffect: useEffectBrandTracking } = React;

function BrandTrackingPage({ channel = "dtc" }) {
  const [data, setData] = useStateBrandTracking(null);
  const [loading, setLoading] = useStateBrandTracking(true);
  const [error, setError] = useStateBrandTracking("");

  useEffectBrandTracking(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    readDashboard(`/api/admin/tracking?channel=${encodeURIComponent(channel)}`, { credentials: "same-origin" })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || "Failed to load tracking");
        return body;
      })
      .then((body) => {
        if (!cancelled) setData(body);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || "Failed to load tracking");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [channel]);

  const channelLabel = channel === "amazon" ? "Amazon" : "DTC";
  const label = data?.label || (channel === "amazon" ? "Attribution tag" : "UTM");

  return (
    <div className="cfg-page brand-inserts-page">
      <CfgSection
        title="Tracking"
        desc={channel === "amazon"
          ? "Attribution tag configured by Hommio. Read-only for brands."
          : "UTM configured by Hommio. Read-only for brands."}
      >
        {loading && <PageLoading />}
        {error && <p role="alert">{error}</p>}
        {!loading && !error && data && (
          <dl className="brand-insert-facts" data-tracking-editable="false" data-tracking-channel={channel}>
            <dt>{label}</dt>
            <dd data-tracking-value={data.value}>{data.value || "—"}</dd>
            <dt>Channel</dt>
            <dd>{channelLabel}</dd>
          </dl>
        )}
        {!loading && !error && !data && (
          <p>No tracking tag is configured for {channelLabel}.</p>
        )}
      </CfgSection>
    </div>
  );
}

window.BrandTrackingPage = BrandTrackingPage;
