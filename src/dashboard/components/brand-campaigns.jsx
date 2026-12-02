import { readDashboard } from "../lib/page-data.js";
// Campaign list for the logged-in FridgeChannel Admin. One channel at a time.
const { useState: useStateBrandCampaigns, useEffect: useEffectBrandCampaigns } = React;

function campaignBlockLabel(blockType) {
  if (blockType === "banner") return "Banner";
  if (blockType === "survey_coupon_reward") return "Survey reward";
  if (blockType === "hero") return "Hero";
  if (blockType === "recommended_products") return "Recommended products";
  if (blockType === "offer") return "Offer";
  return blockType;
}

function campaignBlockSummary(block) {
  const payload = block?.payload;
  if (block?.block_type === "banner") return payload?.alt || "—";
  if (block?.block_type === "survey_coupon_reward") return "Automatic coupon after survey completion";
  if (block?.block_type === "hero") return payload?.title || "—";
  if (block?.block_type === "recommended_products") {
    const products = Array.isArray(payload?.products) ? payload.products : [];
    return products.join(", ") || "—";
  }
  if (block?.block_type === "offer") {
    if (!payload?.kind) return "—";
    return `${payload.kind} ${payload.id || ""}`.trim();
  }
  if (payload && typeof payload.text === "string") return payload.text;
  if (payload == null) return "—";
  return JSON.stringify(payload);
}

function campaignAudienceSummary(rule) {
  if (rule?.kind === "batch") return `Batch ${rule.boxId}`;
  if (rule?.kind === "dimension") return `${rule.dimensionKey} = ${rule.value}`;
  return "";
}

function campaignWhen(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value || "—";
  return date.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
}

function BrandCampaignsPage({ channel = "dtc", review = false, onOpenEditor }) {
  const [data, setData] = useStateBrandCampaigns(null);
  const [loading, setLoading] = useStateBrandCampaigns(true);
  const [error, setError] = useStateBrandCampaigns("");

  useEffectBrandCampaigns(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    readDashboard(`/api/admin/campaigns?channel=${encodeURIComponent(channel)}`, { credentials: "same-origin" })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || "Failed to load campaigns");
        return body;
      })
      .then((body) => {
        if (!cancelled) setData(body);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || "Failed to load campaigns");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [channel]);

  const channelLabel = channel === "amazon" ? "Amazon" : "DTC";
  const campaigns = data?.campaigns || [];

  return (
    <main className="admin-content">
      <div className="cfg-page brand-inserts-page">
        <CfgSection
          title={review ? "Preview & Publish" : "Campaign"}
          desc={review ? `Review ${channelLabel} audiences, delivery windows and content before publishing from the editor.` : `${channelLabel} campaigns. A card sees this content when it matches the audience and the window.`}
          action={(
            <button type="button" className="btn accent" onClick={() => onOpenEditor?.()}>
              {review ? "Open publish editor" : "New campaign"}
            </button>
          )}
        >
          {loading && <PageLoading />}
          {error && <p role="alert">{error}</p>}
          {!loading && !error && campaigns.length === 0 && (
            <p>No campaigns for {channelLabel}.</p>
          )}
          {!loading && !error && campaigns.length > 0 && (
            <div className="brand-insert-list" role="list">
              {campaigns.map((campaign) => (
                <article
                  key={campaign.id}
                  className="brand-list-card is-static"
                  role="listitem"
                  data-campaign-id={campaign.id}
                  data-campaign-channel={campaign.channel}
                  data-campaign-status={campaign.status}
                >
                  <header className="brand-list-card-head">
                    <h3 className="brand-list-card-title">{campaign.name}</h3>
                    <button type="button" className="btn" onClick={() => onOpenEditor?.(campaign.id)}>
                      {review ? "Review in editor" : "Edit"}
                    </button>
                  </header>
                  <dl className="brand-list-card-facts">
                    <div>
                      <dt>Status</dt>
                      <dd>{campaign.status === "published" ? "Published" : campaign.status}</dd>
                    </div>
                    <div>
                      <dt>Window</dt>
                      <dd>{campaignWhen(campaign.startsAt)} – {campaignWhen(campaign.endsAt)}</dd>
                    </div>
                    <div>
                      <dt>Audience</dt>
                      <dd>
                        {(campaign.audience || []).map(campaignAudienceSummary).filter(Boolean).join(" · ") || "No audience"}
                      </dd>
                    </div>
                    <div>
                      <dt>Blocks</dt>
                      <dd>{(campaign.blocks || []).length}</dd>
                    </div>
                    <div>
                      <dt>Channel</dt>
                      <dd>{campaign.channel === "amazon" ? "Amazon" : "DTC"}</dd>
                    </div>
                    <div>
                      <dt>Campaign ID</dt>
                      <dd>{campaign.id}</dd>
                    </div>
                  </dl>
                  <ul className="brand-campaign-blocks">
                    {(campaign.blocks || []).map((block, index) => (
                      <li key={`${block.block_type}-${index}`} data-block-type={block.block_type}>
                        <span>{campaignBlockLabel(block.block_type)}</span>
                        {block.block_type === "offer" ? (
                          <span data-offer-kind={block.payload?.kind || ""} data-offer-id={block.payload?.id || ""}>
                            {campaignBlockSummary(block)}
                          </span>
                        ) : (
                          <span>{campaignBlockSummary(block)}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                </article>
              ))}
            </div>
          )}
        </CfgSection>
      </div>
    </main>
  );
}

window.BrandCampaignsPage = BrandCampaignsPage;
