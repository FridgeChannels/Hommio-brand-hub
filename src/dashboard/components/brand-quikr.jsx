import { readDashboard } from "../lib/page-data.js";
import { QuikrShortcuts } from "./quikr-shortcuts.jsx";
// Quikr for the logged-in FridgeChannel Admin.
// Candidates come from the Hommio guide, the catalog, a published campaign for a card, and brand links.
// A search never leaves this page. The admin connection does not cancel a subscription.
const { useState: useStateBrandQuikr, useEffect: useEffectBrandQuikr } = React;

function quikrPurposeLabel(purpose) {
  const value = String(purpose || "").trim().toLowerCase();
  if (value === "subscribe") return "Subscribe";
  if (value === "unsubscribe") return "Unsubscribe";
  if (value === "cart") return "Cart";
  if (!value) return "Link";
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function BrandQuikrPage({ channel = "dtc", readOnly = false }) {
  const [data, setData] = useStateBrandQuikr(null);
  const [loading, setLoading] = useStateBrandQuikr(true);
  const [error, setError] = useStateBrandQuikr("");
  const [purpose, setPurpose] = useStateBrandQuikr("unsubscribe");
  const [customPurpose, setCustomPurpose] = useStateBrandQuikr("");
  const [title, setTitle] = useStateBrandQuikr("");
  const [url, setUrl] = useStateBrandQuikr("");
  const [intent, setIntent] = useStateBrandQuikr("");
  const [serial, setSerial] = useStateBrandQuikr("");
  const [saving, setSaving] = useStateBrandQuikr(false);
  const [searching, setSearching] = useStateBrandQuikr(false);
  const [answer, setAnswer] = useStateBrandQuikr(null);

  useEffectBrandQuikr(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    setAnswer(null);
    readDashboard(`/api/admin/quikr?channel=${encodeURIComponent(channel)}`, { credentials: "same-origin" })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || "Failed to load Quikr");
        return body;
      })
      .then((body) => {
        if (!cancelled) setData(body);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || "Failed to load Quikr");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [channel]);

  const saveLink = async (event) => {
    event.preventDefault();
    if (saving) return;
    const nextPurpose = (purpose === "other" ? customPurpose : purpose).trim();
    const nextTitle = title.trim();
    const nextUrl = url.trim();
    if (!nextPurpose || !nextTitle || !nextUrl) {
      setError("Enter a purpose, a name, and an http(s) link.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const res = await readDashboard("/api/admin/quikr", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "add-link",
          channel,
          purpose: nextPurpose,
          title: nextTitle,
          url: nextUrl,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Could not save the link");
      setData(body);
      setTitle("");
      setUrl("");
      setCustomPurpose("");
      setAnswer(null);
    } catch (err) {
      setError(err.message || "Could not save the link");
    } finally {
      setSaving(false);
    }
  };

  const findCandidates = async (event) => {
    event.preventDefault();
    if (searching) return;
    const text = intent.trim();
    if (!text) {
      setError("Enter what the customer wants.");
      return;
    }
    setSearching(true);
    setError("");
    try {
      const res = await readDashboard("/api/admin/quikr", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "match",
          channel,
          text,
          sn: serial.trim(),
          customerLoggedIn: false,
          customerScope: false,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Could not match that intent");
      if (body.autoNavigate) throw new Error("Quikr must not open a page on its own");
      setData((current) => ({ ...current, document: body.document }));
      setAnswer({
        found: body.found === true,
        explanation: typeof body.explanation === "string" && body.explanation
          ? body.explanation
          : "Nothing in this guide matches that.",
        result: body.result && body.result.id ? body.result : null,
      });
    } catch (err) {
      setError(err.message || "Could not match that intent");
    } finally {
      setSearching(false);
    }
  };

  const channelLabel = channel === "amazon" ? "Amazon" : "DTC";
  const links = data?.links || [];
  const products = data?.products || [];
  const guide = String(data?.document || "");
  const guideLines = guide.split("\n").map((line) => line.trim()).filter(Boolean);

  return (
    <main className="admin-content">
      <div className="cfg-page brand-inserts-page">
        <CfgSection
          title="Quikr"
          desc={`${channelLabel}. You maintain links for this channel: subscribe, cart, unsubscribe, browse, and extras. The guide is rebuilt from this channel's products, usable coupons, published campaigns, and those links. A search stays inside the guide. Not found means nothing opens. This page does not cancel a subscription.`}
        >
          <QuikrShortcuts key={channel} channel={channel} readOnly={readOnly} />
          {loading && <PageLoading />}
          {error && <p role="alert">{error}</p>}
          {!loading && data && (
            <>
              <section className="brand-box" data-document-editable="false" data-quikr-document="">
                <h3>Hommio guide</h3>
                <p className="brand-campaign-note">Rebuilt when products, coupons, campaigns, or your links change. You cannot edit the guide.</p>
                <p data-quikr-model={data.modelConnected ? "connected" : "missing"}>
                  {data.modelConnected
                    ? "GPT-OSS 20B reads this saved guide and may only choose one entry."
                    : "Add OPENROUTER_API_KEY. Matching stays off until the model is connected."}
                </p>
                {guideLines.map((line, index) => (
                  <p key={`${index}-${line}`}>{line.replace(/^#+\s*/, "")}</p>
                ))}
              </section>

              <section className="brand-box">
                <h3>Products</h3>
                <p className="brand-campaign-note">Updated when the product catalog is refreshed. Quikr does not add an address from outside that catalog.</p>
                {products.length === 0 ? (
                  <p>No products in this catalog yet.</p>
                ) : (
                  <div className="brand-insert-list" role="list">
                    {products.map((product) => (
                      <article key={product.id} role="listitem" className="brand-list-card is-static" data-quikr-product={product.id}>
                        <header className="brand-list-card-head">
                          <h3 className="brand-list-card-title">{product.title}</h3>
                          <span>{channelLabel}</span>
                        </header>
                        <dl className="brand-list-card-facts">
                          <div>
                            <dt>Product ID</dt>
                            <dd>{product.id}</dd>
                          </div>
                          {channel === "amazon" ? (
                            <>
                              <div>
                                <dt>Product types</dt>
                                <dd>{product.productTypes?.length > 0 ? product.productTypes.join(", ") : "—"}</dd>
                              </div>
                              <div>
                                <dt>Classifications</dt>
                                <dd>{product.classifications?.length > 0 ? product.classifications.join(", ") : "—"}</dd>
                              </div>
                            </>
                          ) : (
                            <>
                              <div>
                                <dt>Tags</dt>
                                <dd>{product.tags?.length > 0 ? product.tags.join(", ") : "No tags"}</dd>
                              </div>
                              <div>
                                <dt>Product type</dt>
                                <dd>{product.productType || "—"}</dd>
                              </div>
                            </>
                          )}
                          <div>
                            <dt>Catalog URL</dt>
                            <dd>{product.url || "In catalog"}</dd>
                          </div>
                        </dl>
                      </article>
                    ))}
                  </div>
                )}
              </section>

              <section className="brand-box">
                <h3>Brand links</h3>
                <p className="brand-campaign-note">Subscribe, unsubscribe, cart, and extras such as delivery frequency.</p>
                {links.length === 0 ? (
                  <p>No brand links yet.</p>
                ) : (
                  <div className="brand-insert-list" role="list">
                    {links.map((link) => (
                      <article
                        key={`${link.purpose}-${link.url}`}
                        role="listitem"
                        className="brand-list-card is-static"
                        data-quikr-link={link.url}
                      >
                        <header className="brand-list-card-head">
                          <h3 className="brand-list-card-title">{link.title}</h3>
                          <a href={link.url} rel="noreferrer" target="_blank">Open link</a>
                        </header>
                        <dl className="brand-list-card-facts">
                          <div>
                            <dt>Purpose</dt>
                            <dd>{quikrPurposeLabel(link.purpose)}</dd>
                          </div>
                          <div>
                            <dt>URL</dt>
                            <dd>{link.url}</dd>
                          </div>
                        </dl>
                      </article>
                    ))}
                  </div>
                )}
                <form className="brand-campaign-form" onSubmit={saveLink}>
                  <label htmlFor="quikr-purpose">
                    Purpose
                    <select
                      id="quikr-purpose"
                      className="cfg-input"
                      value={purpose}
                      onChange={(event) => setPurpose(event.target.value)}
                    >
                      <option value="subscribe">Subscribe</option>
                      <option value="unsubscribe">Unsubscribe</option>
                      <option value="cart">Cart</option>
                      <option value="browse">Browse</option>
                      <option value="other">Other</option>
                    </select>
                  </label>
                  {purpose === "other" && (
                    <label htmlFor="quikr-custom-purpose">
                      Custom purpose
                      <input
                        id="quikr-custom-purpose"
                        className="cfg-input"
                        value={customPurpose}
                        onChange={(event) => setCustomPurpose(event.target.value)}
                        placeholder="Delivery frequency"
                        autoComplete="off"
                      />
                    </label>
                  )}
                  <label htmlFor="quikr-title">
                    Name
                    <input
                      id="quikr-title"
                      className="cfg-input"
                      value={title}
                      onChange={(event) => setTitle(event.target.value)}
                      autoComplete="off"
                    />
                  </label>
                  <label htmlFor="quikr-url">
                    Link
                    <input
                      id="quikr-url"
                      className="cfg-input"
                      value={url}
                      onChange={(event) => setUrl(event.target.value)}
                      placeholder="https://"
                      autoComplete="off"
                    />
                  </label>
                  <button type="submit" className="btn" data-save-quikr-link="">
                    {saving ? "Saving" : "Add link"}
                  </button>
                </form>
              </section>

              <section className="brand-box">
                <h3>Try an intent</h3>
                <p className="brand-campaign-note">
                  Unsubscribe, skip, and cart use the links added on this page. This page does not cancel a subscription.
                </p>
                <form className="brand-campaign-form" onSubmit={findCandidates}>
                  <label htmlFor="quikr-intent">
                    What the customer wants
                    <input
                      id="quikr-intent"
                      className="cfg-input"
                      value={intent}
                      onChange={(event) => setIntent(event.target.value)}
                      autoComplete="off"
                    />
                  </label>
                  <label htmlFor="quikr-sn">
                    Card SN
                    <input
                      id="quikr-sn"
                      className="cfg-input"
                      value={serial}
                      onChange={(event) => setSerial(event.target.value)}
                      placeholder="Optional"
                      autoComplete="off"
                    />
                  </label>
                  <button type="submit" className="btn" data-quikr-match="">
                    {searching ? "Matching" : "Find candidates"}
                  </button>
                </form>
                <div data-auto-navigate="false">
                  {answer === null && <p>Find a match to preview one entry. Nothing opens until you choose a page.</p>}
                  {answer !== null && (
                    <p data-quikr-explanation="" data-quikr-found={answer.found ? "true" : "false"}>
                      {answer.explanation || "Nothing in this guide matches that."}
                    </p>
                  )}
                  {answer?.result && (
                    <article
                      className="brand-list-card is-static"
                      data-quikr-candidate={answer.result.url}
                      data-quikr-source={answer.result.source}
                    >
                      <header className="brand-list-card-head">
                        <h3 className="brand-list-card-title">{answer.result.title}</h3>
                        {/^https?:\/\//i.test(answer.result.url || "") ? (
                          <a href={answer.result.url} rel="noreferrer" target="_blank">Open</a>
                        ) : null}
                      </header>
                      <dl className="brand-list-card-facts">
                        <div>
                          <dt>Entry</dt>
                          <dd>{answer.result.id}</dd>
                        </div>
                        <div>
                          <dt>Source</dt>
                          <dd>{answer.result.source}</dd>
                        </div>
                        <div>
                          <dt>URL</dt>
                          <dd>{answer.result.url || "—"}</dd>
                        </div>
                      </dl>
                    </article>
                  )}
                </div>
              </section>
            </>
          )}
        </CfgSection>
      </div>
    </main>
  );
}

window.BrandQuikrPage = BrandQuikrPage;
