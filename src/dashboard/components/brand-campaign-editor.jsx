import { readDashboard } from "../lib/page-data.js";
// Campaign drafts and publishing for the logged-in brand.
const { useState: useStateBrandCampaignEditor, useEffect: useEffectBrandCampaignEditor, useRef: useRefBrandCampaignEditor } = React;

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
  const [priority, setPriority] = useStateBrandCampaignEditor(3);
  const [image, setImage] = useStateBrandCampaignEditor(null);
  const [targetUrl, setTargetUrl] = useStateBrandCampaignEditor("");
  const [reward, setReward] = useStateBrandCampaignEditor(null);
  const [preparing, setPreparing] = useStateBrandCampaignEditor("");
  const [imageError, setImageError] = useStateBrandCampaignEditor("");
  const [prompt, setPrompt] = useStateBrandCampaignEditor("");
  const imageRequest = useRefBrandCampaignEditor(null);
  const [saved, setSaved] = useStateBrandCampaignEditor("");

  useEffectBrandCampaignEditor(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    setImageError("");
    setPreparing("");
    setPrompt("");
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
        const config = campaign?.draft || campaign;
        const banner = config?.blocks?.find((block) => block.block_type === "banner")?.payload;
        const surveyReward = config?.blocks?.find((block) => block.block_type === "survey_coupon_reward")?.payload;
        const values = {};
        for (const rule of config?.audience || []) {
          if (rule.kind === "dimension" && rule.dimensionKey) values[rule.dimensionKey] = rule.value || "";
        }
        setCampaignId(campaign?.id || "");
        setName(config?.name || "");
        setStartsAt(campaignLocalInput(config?.startsAt));
        setEndsAt(campaignLocalInput(config?.endsAt));
        setPriority(config?.priority ?? 3);
        setBatchIds((config?.audience || []).filter((rule) => rule.kind === "batch").map((rule) => rule.boxId));
        setDimensionValues(values);
        setImage(banner?.imageUrl ? banner : null);
        setTargetUrl(banner?.targetUrl || "");
        setReward(surveyReward || null);
        setSaved("");
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || "Failed to load the editor");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; imageRequest.current?.abort(); };
  }, [channel]);

  const channelLabel = channel === "amazon" ? "Amazon" : "DTC";
  const batches = options?.batches || [];
  const dimensions = options?.dimensions || [];
  const surveys = options?.surveys || [];
  const coupons = options?.rewardCoupons || [];
  const bannerReady = Boolean(image?.imageUrl);

  async function prepareBanner(source, file) {
    setImageError("");
    if (source === "ai" && !prompt.trim()) {
      setImageError("Describe the image you want to generate.");
      return;
    }
    if (file && (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 8 * 1024 * 1024)) {
      setImageError("Choose a PNG, JPEG or WebP image up to 8 MB.");
      return;
    }
    const request = new AbortController();
    imageRequest.current = request;
    setPreparing(source === "ai" ? "Generating image…" : "Uploading image…");
    try {
      const sourceData = file ? { image: await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error("This image could not be read."));
        reader.readAsDataURL(file);
      }) } : { prompt: prompt.trim() };
      const result = await readDashboard("/api/admin/campaigns/banner", {
        method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        signal: request.signal, body: JSON.stringify({ channel, source, alt: name.trim(), ...sourceData }),
      });
      const body = await result.json().catch(() => ({}));
      if (!result.ok || !body.imageUrl) throw new Error(body.error || "Could not prepare the Banner image.");
      if (!request.signal.aborted) setImage(body);
    } catch (err) {
      if (!request.signal.aborted) setImageError(err.message);
    } finally {
      if (!request.signal.aborted) setPreparing("");
    }
  }

  const save = async (publish) => {
    setError("");
    setSaved("");
    const starts = new Date(startsAt);
    const ends = new Date(endsAt);
    if (!name.trim()) {
      setError("Enter a campaign name.");
      return;
    }
    const audience = [
      ...batchIds.map((boxId) => ({ kind: "batch", boxId })),
      ...Object.entries(dimensionValues)
        .filter(([, value]) => String(value || "").trim())
        .map(([dimensionKey, value]) => ({ kind: "dimension", dimensionKey, value: String(value).trim() })),
    ];
    if (publish && (Number.isNaN(starts.getTime()) || Number.isNaN(ends.getTime()) || !audience.length)) {
      setError("Enter a start and an end, and choose an audience.");
      return;
    }
    if (publish && (!bannerReady || !targetUrl.trim() || reward && (!reward.surveyId || !reward.couponId))) {
      setError("Choose a Banner image and add its link. A survey reward needs a survey and a coupon.");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        channel, name: name.trim(), priority: Number(priority), audience,
        startsAt: Number.isNaN(starts.getTime()) ? "" : starts.toISOString(),
        endsAt: Number.isNaN(ends.getTime()) ? "" : ends.toISOString(),
        blocks: [
          { block_type: "banner", payload: { productIds: image?.productIds || [], imageUrl: image?.imageUrl || "", alt: image?.alt || "", targetUrl: targetUrl.trim() } },
          ...(reward ? [{ block_type: "survey_coupon_reward", payload: reward }] : []),
        ],
      };
      if (!publish) payload.action = "save-draft";
      if (campaignId) payload.id = campaignId;
      const res = await readDashboard("/api/admin/campaigns", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Could not save the campaign");
      if (publish) onOpenCampaigns?.();
      else {
        setCampaignId(body.campaign.id);
        const url = new URL(location.href);
        url.searchParams.set("id", body.campaign.id);
        history.replaceState(history.state, "", url);
        setSaved("Draft saved.");
      }
    } catch (err) {
      setError(err.message || "Could not save the campaign");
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
            <form className="brand-campaign-form" onSubmit={(event) => { event.preventDefault(); save(true); }}>
              {saved && <p role="status">{saved}</p>}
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
              <label className="cfg-field">
                <span className="cfg-label">Priority</span>
                <input className="cfg-input" type="number" min="1" max="99" value={priority} onChange={(event) => setPriority(event.target.value)} />
              </label>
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
              <fieldset className="brand-campaign-offer" data-block-type="banner">
                <legend>Banner</legend>
                {bannerReady && <img src={image.imageUrl} alt={image.alt} style={{ display: "block", maxWidth: "100%", width: 480 }} />}
                <label className="cfg-field">
                  <span className="cfg-label">Upload Banner image</span>
                  <input className="cfg-input" type="file" accept="image/png,image/jpeg,image/webp" disabled={Boolean(preparing) || saving}
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      event.target.value = "";
                      if (file) void prepareBanner("upload", file);
                    }} />
                </label>
                <details>
                  <summary>Generate with AI</summary>
                  <label className="cfg-field">
                    <span className="cfg-label">Image description</span>
                    <textarea className="cfg-input" rows="3" maxLength="1000" value={prompt} disabled={Boolean(preparing) || saving}
                      onChange={(event) => setPrompt(event.target.value)} />
                  </label>
                  <button type="button" className="btn" disabled={Boolean(preparing) || saving} onClick={() => void prepareBanner("ai")}>Generate image</button>
                </details>
                {preparing && <p role="status">{preparing}</p>}
                {imageError && <p role="alert">{imageError}</p>}
                <label className="cfg-field">
                  <span className="cfg-label">Banner link</span>
                  <input type="url" className="cfg-input" value={targetUrl} onChange={(event) => setTargetUrl(event.target.value)} />
                </label>
              </fieldset>
              <fieldset className="brand-campaign-offer" data-block-type="survey_coupon_reward">
                <legend>Survey reward</legend>
                <label className="brand-campaign-check">
                  <input type="checkbox" checked={Boolean(reward)} disabled={!coupons.length && !reward}
                    onChange={(event) => setReward(event.target.checked ? { surveyId: "", couponId: "" } : null)} />
                  <span>Enable automatic coupon</span>
                </label>
                {!coupons.length && <p className="brand-campaign-note">No issuable coupons on this channel.</p>}
                {reward && [["Survey", "surveyId", surveys], ["Coupon", "couponId", coupons]].map(([label, key, choices]) => (
                  <label key={key} className="cfg-field">
                    <span className="cfg-label">{label}</span>
                    <select className="cfg-input" value={reward[key]} onChange={(event) => setReward({ ...reward, [key]: event.target.value })}>
                      <option value="">Select {label.toLowerCase()}</option>
                      {choices.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
                    </select>
                  </label>
                ))}
              </fieldset>
              <CfgActions>
                <button type="button" className="btn" disabled={saving || Boolean(preparing)} onClick={() => save(false)}>Save draft</button>
                <button type="submit" className="btn accent" disabled={saving || Boolean(preparing)}>
                  {saving ? "Saving…" : "Publish"}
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
