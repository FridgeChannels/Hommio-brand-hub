import { readDashboard } from "../lib/page-data.js";
// Community for the logged-in FridgeChannel Admin.
// Hommio turns the feature on after the brand's email. The brand then sets sync.
const { useState: useStateBrandCommunity, useEffect: useEffectBrandCommunity } = React;

function communityTimeLabel(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return String(iso || "");
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(date);
}

function communitySourceLabel(source) {
  if (source === "instagram") return "Instagram";
  if (source === "x") return "X";
  if (source === "product_review") return "Product review";
  if (source === "amazon_review") return "Amazon review";
  return String(source || "");
}

function BrandCommunityPage({ channel = "dtc", view = null }) {
  const [data, setData] = useStateBrandCommunity(view);
  const [loading, setLoading] = useStateBrandCommunity(view == null);
  const [saving, setSaving] = useStateBrandCommunity(false);
  const [error, setError] = useStateBrandCommunity("");
  const [draftSources, setDraftSources] = useStateBrandCommunity(view?.sources || []);
  const [draftTags, setDraftTags] = useStateBrandCommunity(view?.tags || []);

  useEffectBrandCommunity(() => {
    if (view) {
      setData(view);
      setDraftSources(view.sources || []);
      setDraftTags(view.tags || []);
      setLoading(false);
      setError("");
      return undefined;
    }
    let cancelled = false;
    setLoading(true);
    setError("");
    readDashboard(`/api/admin/community?channel=${encodeURIComponent(channel)}`, { credentials: "same-origin" })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || "Failed to load community");
        return body;
      })
      .then((body) => {
        if (cancelled) return;
        setData(body);
        setDraftSources(body.sources || []);
        setDraftTags(body.tags || []);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || "Failed to load community");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [channel, view]);

  const postSetting = async (action, extra) => {
    setSaving(true);
    setError("");
    try {
      const res = await readDashboard("/api/admin/community", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, channel, ...extra }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Could not save community settings");
      setData(body);
      setDraftSources(body.sources || []);
      setDraftTags(body.tags || []);
    } catch (err) {
      setError(err.message || "Could not save community settings");
    } finally {
      setSaving(false);
    }
  };

  const toggleDraft = (list, setList, value) => {
    setList(list.includes(value) ? list.filter((item) => item !== value) : [...list, value]);
  };

  const saveCustom = async (event) => {
    event.preventDefault();
    if (saving) return;
    if (draftSources.length === 0) {
      setError("Choose at least one channel.");
      return;
    }
    if (draftTags.length === 0) {
      setError("Choose at least one product tag.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const sourcesRes = await readDashboard("/api/admin/community", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set-sources", channel, sources: draftSources }),
      });
      const sourcesBody = await sourcesRes.json().catch(() => ({}));
      if (!sourcesRes.ok) throw new Error(sourcesBody.error || "Could not save channels");
      const tagsRes = await readDashboard("/api/admin/community", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set-tags", channel, tags: draftTags }),
      });
      const tagsBody = await tagsRes.json().catch(() => ({}));
      if (!tagsRes.ok) throw new Error(tagsBody.error || "Could not save tags");
      setData(tagsBody);
      setDraftSources(tagsBody.sources || []);
      setDraftTags(tagsBody.tags || []);
    } catch (err) {
      setError(err.message || "Could not save community settings");
    } finally {
      setSaving(false);
    }
  };

  const posts = data?.posts || [];

  return (
    <main className="admin-content">
      <div className="cfg-page brand-inserts-page">
        <CfgSection
          title="Community"
          desc={channel === "amazon"
            ? "Amazon reviews already matched to one product."
            : "Posts and reviews already matched to one product."}
        >
          {loading && <PageLoading />}
          {error && <p role="alert">{error}</p>}
          {!loading && !error && data && !data.enabled && (
            <section className="brand-box" data-community-enabled="false">
              <h3>Written authorization</h3>
              <p>Send a written authorization email to Hommio. Community stays off until Hommio turns it on for this brand. This page does not keep the email.</p>
            </section>
          )}
          {!loading && data?.enabled && (
            <>
              <section className="brand-box" data-community-enabled="true">
                <label className="brand-check-label">
                  <input
                    type="checkbox"
                    data-community-sync=""
                    checked={!!data.sync}
                    disabled={saving}
                    onChange={(event) => postSetting("set-sync", { sync: event.target.checked })}
                  />
                  Sync
                </label>
                <p className="brand-form-hint">Hommio collects new posts only while sync is on. Posts already stored stay in the list.</p>
                {channel !== "amazon" && (
                  <fieldset className="brand-coupon-form">
                    <label className="brand-check-label">
                      <input
                        type="radio"
                        name="community-mode"
                        checked={data.mode !== "custom"}
                        disabled={saving}
                        onChange={() => postSetting("set-mode", { mode: "default" })}
                      />
                      Hommio finds good reviews
                    </label>
                    <p className="brand-form-hint">4 and 5 star reviews with text, matched to one product.</p>
                    <label className="brand-check-label">
                      <input
                        type="radio"
                        name="community-mode"
                        checked={data.mode === "custom"}
                        disabled={saving}
                        onChange={() => postSetting("set-mode", { mode: "custom" })}
                      />
                      Choose channels and tags
                    </label>
                    {data.mode === "custom" && (
                      <form onSubmit={saveCustom}>
                        <h3>Channels</h3>
                        {(data.availableSources || []).map((source) => (
                          <label className="brand-check-label" key={source}>
                            <input
                              type="checkbox"
                              data-community-source={source}
                              checked={draftSources.includes(source)}
                              disabled={saving}
                              onChange={() => toggleDraft(draftSources, setDraftSources, source)}
                            />
                            {communitySourceLabel(source)}
                          </label>
                        ))}
                        <h3>Product tags</h3>
                        {(data.availableTags || []).length === 0 && <p className="brand-form-hint">No product tags on this channel.</p>}
                        {(data.availableTags || []).map((tag) => (
                          <label className="brand-check-label" key={tag}>
                            <input
                              type="checkbox"
                              data-community-tag={tag}
                              checked={draftTags.includes(tag)}
                              disabled={saving}
                              onChange={() => toggleDraft(draftTags, setDraftTags, tag)}
                            />
                            {tag}
                          </label>
                        ))}
                        <p><button type="submit" className="btn" disabled={saving}>Save settings</button></p>
                      </form>
                    )}
                  </fieldset>
                )}
                {channel === "amazon" && (
                  <p className="brand-form-hint">Hommio finds good reviews for your products.</p>
                )}
              </section>
              <section>
                {posts.length === 0 && <p data-community-empty="">No posts yet.</p>}
                <div className="brand-insert-list" role="list">
                  {posts.map((post) => (
                    <article
                      key={post.sourceUrl}
                      className="brand-list-card is-static"
                      role="listitem"
                      data-community-post={post.source}
                    >
                      <header className="brand-list-card-head">
                        <h3 className="brand-list-card-title" data-community-author={post.author}>{post.author}</h3>
                        <a data-community-link={post.sourceUrl} href={post.sourceUrl} rel="noreferrer" target="_blank">
                          Original
                        </a>
                      </header>
                      <dl className="brand-list-card-facts">
                        <div>
                          <dt>Source</dt>
                          <dd data-community-source={post.source}>
                            {communitySourceLabel(post.source)}
                            {post.rating ? <span data-community-rating={post.rating}>{` · ${post.rating} stars`}</span> : null}
                          </dd>
                        </div>
                        <div>
                          <dt>Posted</dt>
                          <dd>
                            <time data-community-time={post.postedAt} dateTime={post.postedAt}>
                              {communityTimeLabel(post.postedAt)}
                            </time>
                          </dd>
                        </div>
                        <div>
                          <dt>Product</dt>
                          <dd>
                            <a data-community-product={post.productUrl} href={post.productUrl} rel="noreferrer" target="_blank">
                              {post.productTitle}
                            </a>
                          </dd>
                        </div>
                      </dl>
                      <p data-community-body={post.body}>{post.body}</p>
                      {post.imageUrl ? (
                        <div className="brand-order-designs">
                          <figure>
                            <img data-community-image={post.imageUrl} src={post.imageUrl} alt="" />
                            <figcaption>Image</figcaption>
                          </figure>
                        </div>
                      ) : null}
                    </article>
                  ))}
                </div>
              </section>
            </>
          )}
        </CfgSection>
      </div>
    </main>
  );
}

window.BrandCommunityPage = BrandCommunityPage;
