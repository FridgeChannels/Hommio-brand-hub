import { readDashboard } from "../lib/page-data.js";
// Campaign editor for the logged-in FridgeChannel Admin. Publishes on save. No card preview.
const { useState: useStateBrandCampaignEditor, useEffect: useEffectBrandCampaignEditor } = React;

function campaignLocalInput(iso) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function BrandCampaignEditorPage({ channel = "dtc", onOpenCampaigns }) {
  const [options, setOptions] = useStateBrandCampaignEditor(null);
  const [loading, setLoading] = useStateBrandCampaignEditor(true);
  const [saving, setSaving] = useStateBrandCampaignEditor(false);
  const [error, setError] = useStateBrandCampaignEditor("");
  const [campaignId, setCampaignId] = useStateBrandCampaignEditor("");
  const [name, setName] = useStateBrandCampaignEditor("");
  const [startsAt, setStartsAt] = useStateBrandCampaignEditor("");
  const [endsAt, setEndsAt] = useStateBrandCampaignEditor("");
  const [batchIds, setBatchIds] = useStateBrandCampaignEditor([]);
  const [dimensionValues, setDimensionValues] = useStateBrandCampaignEditor({});
  const [hero, setHero] = useStateBrandCampaignEditor("");
  const [products, setProducts] = useStateBrandCampaignEditor("");
  const [offerKind, setOfferKind] = useStateBrandCampaignEditor("coupon");
  const [offerId, setOfferId] = useStateBrandCampaignEditor("");

  useEffectBrandCampaignEditor(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    const id = new URLSearchParams(window.location.search).get("id");
    Promise.all([
      readDashboard(`/api/admin/campaigns/editor?channel=${encodeURIComponent(channel)}`, { credentials: "same-origin" }),
      readDashboard(`/api/admin/campaigns?channel=${encodeURIComponent(channel)}`, { credentials: "same-origin" }),
    ])
      .then(async ([editorRes, listRes]) => {
        const editorBody = await editorRes.json().catch(() => ({}));
        const listBody = await listRes.json().catch(() => ({}));
        if (!editorRes.ok) throw new Error(editorBody.error || "Failed to load the editor");
        if (!listRes.ok) throw new Error(listBody.error || "Failed to load campaigns");
        return { editorBody, listBody };
      })
      .then(({ editorBody, listBody }) => {
        if (cancelled) return;
        setOptions(editorBody);
        const campaign = (listBody.campaigns || []).find((item) => item.id === id) || null;
        if (!campaign) {
          setCampaignId("");
          setName("");
          setStartsAt("");
          setEndsAt("");
          setBatchIds([]);
          setDimensionValues({});
          setHero("");
          setProducts("");
          setOfferKind("coupon");
          setOfferId(editorBody.coupons?.[0]?.id || "");
          return;
        }
        const heroBlock = (campaign.blocks || []).find((block) => block.block_type === "hero");
        const productBlock = (campaign.blocks || []).find((block) => block.block_type === "recommended_products");
        const offerBlock = (campaign.blocks || []).find((block) => block.block_type === "offer");
        const values = {};
        for (const rule of campaign.audience || []) {
          if (rule.kind === "dimension" && rule.dimensionKey) values[rule.dimensionKey] = rule.value || "";
        }
        setCampaignId(campaign.id);
        setName(campaign.name || "");
        setStartsAt(campaignLocalInput(campaign.startsAt));
        setEndsAt(campaignLocalInput(campaign.endsAt));
        setBatchIds((campaign.audience || []).filter((rule) => rule.kind === "batch").map((rule) => rule.boxId));
        setDimensionValues(values);
        setHero(heroBlock?.payload?.title || "");
        setProducts(Array.isArray(productBlock?.payload?.products) ? productBlock.payload.products.join("\n") : "");
        setOfferKind(offerBlock?.payload?.kind === "store_promotion" ? "store_promotion" : "coupon");
        setOfferId(offerBlock?.payload?.id || "");
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || "Failed to load the editor");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [channel]);

  const channelLabel = channel === "amazon" ? "Amazon" : "DTC";
  const batches = options?.batches || [];
  const dimensions = options?.dimensions || [];
  const coupons = options?.coupons || [];
  const promotions = options?.promotions || [];
  const offerChoices = offerKind === "store_promotion" ? promotions : coupons;

  const chooseOfferKind = (nextKind) => {
    setOfferKind(nextKind);
    const choices = nextKind === "store_promotion" ? promotions : coupons;
    setOfferId(choices[0]?.id || "");
  };

  const publish = async (event) => {
    event.preventDefault();
    setError("");
    const starts = new Date(startsAt);
    const ends = new Date(endsAt);
    if (!name.trim() || Number.isNaN(starts.getTime()) || Number.isNaN(ends.getTime())) {
      setError("Enter a name, a start, and an end.");
      return;
    }
    const audience = [
      ...batchIds.map((boxId) => ({ kind: "batch", boxId })),
      ...Object.entries(dimensionValues)
        .filter(([, value]) => String(value || "").trim())
        .map(([dimensionKey, value]) => ({ kind: "dimension", dimensionKey, value: String(value).trim() })),
    ];
    if (audience.length === 0) {
      setError("Choose a batch or enter a dimension value.");
      return;
    }
    if (!offerId) {
      setError(offerKind === "store_promotion"
        ? "This channel has no store promotion."
        : "This channel has no coupon.");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        channel,
        name: name.trim(),
        startsAt: starts.toISOString(),
        endsAt: ends.toISOString(),
        audience,
        blocks: [
          { block_type: "hero", payload: { title: hero.trim() } },
          {
            block_type: "recommended_products",
            payload: {
              products: products.split("\n").map((line) => line.trim()).filter(Boolean),
            },
          },
          { block_type: "offer", payload: { kind: offerKind, id: offerId } },
        ],
      };
      if (campaignId) payload.id = campaignId;
      const res = await readDashboard("/api/admin/campaigns", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Could not publish the campaign");
      onOpenCampaigns?.();
    } catch (err) {
      setError(err.message || "Could not publish the campaign");
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="admin-content">
      <div className="cfg-page brand-inserts-page">
        <CfgSection
          title="Campaign Editor"
          desc={`Create a ${channelLabel} campaign. Publishing makes it live for the audience during the window.`}
          action={(
            <button type="button" className="btn" onClick={() => onOpenCampaigns?.()}>
              Back to campaigns
            </button>
          )}
        >
          {loading && <PageLoading />}
          {error && <p role="alert">{error}</p>}
          {!loading && options && (
            <form className="brand-campaign-form" onSubmit={publish}>
              <label className="cfg-field">
                <span className="cfg-label">Name</span>
                <input className="cfg-input" value={name} onChange={(event) => setName(event.target.value)} />
              </label>
              <div className="brand-campaign-times">
                <label className="cfg-field">
                  <span className="cfg-label">Starts</span>
                  <input className="cfg-input" type="datetime-local" value={startsAt} onChange={(event) => setStartsAt(event.target.value)} />
                </label>
                <label className="cfg-field">
                  <span className="cfg-label">Ends</span>
                  <input className="cfg-input" type="datetime-local" value={endsAt} onChange={(event) => setEndsAt(event.target.value)} />
                </label>
              </div>
              <fieldset className="brand-campaign-audience">
                <legend>Audience</legend>
                <p className="brand-campaign-note">A card must match every batch and every dimension value you set.</p>
                {batches.length === 0 && <p>No batches on this channel.</p>}
                <div className="brand-campaign-checks">
                  {batches.map((box) => (
                    <label key={box.id} className="brand-campaign-check">
                      <input
                        type="checkbox"
                        data-audience-batch={box.id}
                        checked={batchIds.includes(box.id)}
                        onChange={(event) => {
                          setBatchIds((current) => (
                            event.target.checked
                              ? [...current, box.id]
                              : current.filter((item) => item !== box.id)
                          ));
                        }}
                      />
                      <span>Batch {box.id}</span>
                    </label>
                  ))}
                </div>
                {dimensions.length === 0 && <p>No filterable dimensions on this channel.</p>}
                {dimensions.map((dimension) => (
                  <label key={dimension.key} className="cfg-field">
                    <span className="cfg-label">{dimension.label || dimension.key}</span>
                    <input
                      className="cfg-input"
                      data-audience-dimension={dimension.key}
                      value={dimensionValues[dimension.key] || ""}
                      placeholder="Value"
                      onChange={(event) => {
                        const next = event.target.value;
                        setDimensionValues((current) => ({ ...current, [dimension.key]: next }));
                      }}
                    />
                  </label>
                ))}
              </fieldset>
              <label className="cfg-field" data-block-type="hero">
                <span className="cfg-label">Hero</span>
                <input className="cfg-input" value={hero} onChange={(event) => setHero(event.target.value)} />
              </label>
              <label className="cfg-field" data-block-type="recommended_products">
                <span className="cfg-label">Recommended products</span>
                <textarea
                  className="cfg-input"
                  rows={4}
                  value={products}
                  onChange={(event) => setProducts(event.target.value)}
                  placeholder="One product per line"
                />
              </label>
              <fieldset className="brand-campaign-offer" data-block-type="offer">
                <legend>Offer</legend>
                <label className="cfg-field">
                  <span className="cfg-label">Type</span>
                  <select className="cfg-input" data-offer-kind value={offerKind} onChange={(event) => chooseOfferKind(event.target.value)}>
                    <option value="coupon">Coupon</option>
                    <option value="store_promotion">Store promotion</option>
                  </select>
                </label>
                <label className="cfg-field">
                  <span className="cfg-label">{offerKind === "store_promotion" ? "Store promotion" : "Coupon"}</span>
                  <select className="cfg-input" data-offer-id value={offerId} onChange={(event) => setOfferId(event.target.value)}>
                    {offerChoices.length === 0 && <option value="">None on this channel</option>}
                    {offerChoices.map((item) => (
                      <option key={item.id} value={item.id}>{item.title || item.id}</option>
                    ))}
                  </select>
                </label>
              </fieldset>
              <CfgActions>
                <button type="submit" className="btn accent" disabled={saving}>
                  {saving ? "Publishing…" : "Publish"}
                </button>
              </CfgActions>
            </form>
          )}
        </CfgSection>
      </div>
    </main>
  );
}

window.BrandCampaignEditorPage = BrandCampaignEditorPage;
