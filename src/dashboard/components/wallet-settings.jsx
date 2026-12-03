import { readDashboard } from "../lib/page-data.js";

const api = "/api/admin/coupons/wallet-settings";

export function WalletSettings() {
  const [values, setValues] = React.useState(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const [notice, setNotice] = React.useState("");
  const [attempt, setAttempt] = React.useState(0);
  React.useEffect(() => {
    let active = true;
    readDashboard(api)
      .then(async (response) => {
        const settings = await response.json();
        if (!response.ok)
          throw new Error(settings.error || "Could not load wallet settings.");
        if (active) setValues(settings);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [attempt]);

  function change(field, value) {
    setNotice("");
    setValues((current) => ({ ...current, [field]: value }));
  }

  async function upload(file) {
    if (!file || busy) return;
    setBusy(true);
    setError("");
    try {
      const image = await bcReadFileAsDataUrl(file);
      change("logoUrl", await BrandCollectApi.uploadImage(image, "logos"));
    } catch (e) {
      setError(e.message || "Could not upload image.");
    } finally {
      setBusy(false);
    }
  }

  async function save(event) {
    event.preventDefault();
    if (busy || !values?.canEdit) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await readDashboard(api, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          logoUrl: values.logoUrl,
          shopUrl: values.shopUrl,
        }),
      });
      const saved = await response.json();
      if (!response.ok)
        throw new Error(saved.error || "Could not save wallet settings.");
      setValues(saved);
      setNotice("Wallet settings saved.");
    } catch (e) {
      setError(e.message || "Could not save wallet settings.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div id="wallet-settings">
      <CfgSection
        title="Wallet settings"
        desc="Shown on the DTC My coupons page for this brand’s magnets."
      >
        {error && (
          <p role="alert">
            {error}{" "}
            {!values && (
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setError("");
                  setAttempt((n) => n + 1);
                }}
              >
                Try again
              </button>
            )}
          </p>
        )}
        {!values && !error && <PageLoading />}
        {values && (
          <form onSubmit={save} className="cfg-form">
            <label className="cfg-field">
              <span className="cfg-label">Points card logo URL</span>
              <input
                type="url"
                className="cfg-input mono"
                placeholder="https://"
                value={values.logoUrl || ""}
                disabled={!values.canEdit || busy}
                onChange={(event) => change("logoUrl", event.target.value)}
              />
            </label>
            {values.canEdit && (
              <label className="btn cfg-upload-btn">
                Upload points card logo
                <input
                  type="file"
                  accept="image/*"
                  hidden
                  disabled={busy}
                  onChange={(event) => upload(event.target.files?.[0])}
                />
              </label>
            )}
            {/^https:\/\//i.test(values.logoUrl || "") && (
              <div className="cfg-image-preview cfg-image-preview--logo">
                <img src={values.logoUrl} alt="Points card logo preview" />
              </div>
            )}
            <label className="cfg-field">
              <span className="cfg-label">Shop Now destination URL</span>
              <input
                type="url"
                className="cfg-input mono"
                placeholder="https://"
                value={values.shopUrl || ""}
                disabled={!values.canEdit || busy}
                onChange={(event) => change("shopUrl", event.target.value)}
              />
              <span className="cfg-hint">
                Use the storefront or collection shoppers should visit from an
                issued coupon. When empty, the connected Shopify storefront is
                used if available.
              </span>
            </label>
            {values.canEdit && (
              <button className="btn" type="submit" disabled={busy}>
                {busy ? "Working…" : "Save wallet settings"}
              </button>
            )}
            {notice && <p role="status">{notice}</p>}
          </form>
        )}
      </CfgSection>
    </div>
  );
}
