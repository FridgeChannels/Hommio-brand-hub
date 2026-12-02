import { readDashboard } from "../lib/page-data.js";
// Actions for the logged-in FridgeChannel Admin. DTC only. Amazon has no actions page.
const { useState: useStateBrandPoints, useEffect: useEffectBrandPoints } = React;

function emptyTierDraft() {
  return { tier: "", points: "", maxPoints: "" };
}

function draftFromAction(action) {
  return {
    points: action.points == null ? "" : String(action.points),
    maxPoints: action.maxPoints == null ? "" : String(action.maxPoints),
    tiers: (action.tiers || []).map((tier) => ({
      tier: tier.tier,
      points: String(tier.points),
      maxPoints: String(tier.maxPoints),
    })),
  };
}

function wholeNumber(value, minimum) {
  if (value === "") return null;
  const number = Number(value);
  if (!Number.isInteger(number) || number < minimum) return null;
  return number;
}

function BrandPointsPage({ channel = "dtc", view }) {
  const hasView = view !== undefined;
  const [data, setData] = useStateBrandPoints(hasView ? view : undefined);
  const [loading, setLoading] = useStateBrandPoints(!hasView && channel !== "amazon");
  const [error, setError] = useStateBrandPoints("");
  const [savingKey, setSavingKey] = useStateBrandPoints("");
  const [drafts, setDrafts] = useStateBrandPoints({});

  const applyView = (next) => {
    setData(next);
    const nextDrafts = {};
    (next?.actions || []).forEach((action) => {
      nextDrafts[action.key] = draftFromAction(action);
    });
    setDrafts(nextDrafts);
  };

  useEffectBrandPoints(() => {
    if (channel === "amazon") {
      setData(null);
      setLoading(false);
      setError("");
      return undefined;
    }
    if (view !== undefined) {
      applyView(view);
      setLoading(false);
      setError("");
      return undefined;
    }
    let cancelled = false;
    setLoading(true);
    setError("");
    readDashboard(`/api/admin/points?channel=${encodeURIComponent(channel)}`, { credentials: "same-origin" })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || "Failed to load actions");
        return body;
      })
      .then((body) => {
        if (!cancelled) applyView(body.available === false ? null : body);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || "Failed to load actions");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [channel, view]);

  const postPoints = async (payload) => {
    const res = await readDashboard("/api/admin/points", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || "Could not update this action");
    return body;
  };

  const setEnabled = async (key, enabled) => {
    if (savingKey) return;
    setSavingKey(key);
    setError("");
    try {
      const body = await postPoints({ action: enabled ? "enable" : "disable", channel, key });
      applyView(body);
    } catch (err) {
      setError(err.message || "Could not update this action");
    } finally {
      setSavingKey("");
    }
  };

  const saveAction = async (event, key) => {
    event.preventDefault();
    if (savingKey) return;
    const draft = drafts[key] || { points: "", maxPoints: "", tiers: [] };
    const points = wholeNumber(draft.points, 0);
    const maxPoints = wholeNumber(draft.maxPoints, 0);
    if (points == null) {
      setError("Enter points as a whole number, 0 or more.");
      return;
    }
    if (maxPoints == null || maxPoints < points) {
      setError("Most one card can earn must be a whole number, at least the points for one completion.");
      return;
    }
    const tiers = [];
    for (const row of draft.tiers || []) {
      const name = String(row.tier || "").trim();
      if (!name && row.points === "" && row.maxPoints === "") continue;
      const tierPoints = wholeNumber(row.points, 0);
      const tierMax = wholeNumber(row.maxPoints, 0);
      if (!name || tierPoints == null || tierMax == null || tierMax < tierPoints) {
        setError("Each tier needs a name, points, and a maximum at least that large.");
        return;
      }
      tiers.push({ tier: name, points: tierPoints, maxPoints: tierMax });
    }
    setSavingKey(key);
    setError("");
    try {
      const body = await postPoints({
        action: "configure",
        channel,
        key,
        points,
        maxPoints,
        tiers,
      });
      applyView(body);
    } catch (err) {
      setError(err.message || "Could not save this action");
    } finally {
      setSavingKey("");
    }
  };

  const updateDraft = (key, patch) => {
    setDrafts((prev) => ({
      ...prev,
      [key]: { ...(prev[key] || { points: "", maxPoints: "", tiers: [] }), ...patch },
    }));
  };

  if (channel === "amazon") {
    return (
      <main className="admin-content">
        <div className="cfg-page brand-inserts-page">
          <CfgSection title="Points" desc="Actions belong to DTC rewards.">
            <p data-points-available="false">Actions are not available for Amazon.</p>
          </CfgSection>
        </div>
      </main>
    );
  }

  const screen = data;

  return (
    <main className="admin-content">
      <div className="cfg-page brand-inserts-page" data-points-editable={screen ? "true" : ""}>
        <CfgSection
          title="Points"
          desc="Hommio keeps this list. Turn an action on, then set the points and the most one card can earn."
        >
          {(loading || !screen) && !error && <PageLoading />}
          {error && <p role="alert">{error}</p>}
          {!loading && !error && screen && (
            <>
              <p className="brand-task-lead" data-balance-source={screen.balanceSource}>
                {screen.tokiConnected
                  ? "Toki keeps the point balance. The reward you set here stays on this page."
                  : "Hommio keeps the point balance until Toki is connected."}
              </p>
              <div className="brand-insert-list" role="list">
                {screen.actions.map((action) => {
                  const draft = drafts[action.key] || draftFromAction(action);
                  const summary = [
                    action.points == null ? "" : `everyone ${action.points} up to ${action.maxPoints}`,
                    ...(action.tiers || []).map((tier) => `${tier.tier} ${tier.points} up to ${tier.maxPoints}`),
                  ].filter(Boolean).join("; ");
                  return (
                    <article
                      key={action.key}
                      role="listitem"
                      className="brand-list-card is-static"
                      data-action-key={action.key}
                      data-action-enabled={action.enabled ? "true" : "false"}
                    >
                      <header className="brand-list-card-head">
                        <div>
                          <h3 className="brand-list-card-title">{action.label}</h3>
                          <p>{action.outcome}</p>
                        </div>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          data-action-toggle={action.key}
                          disabled={savingKey === action.key}
                          onClick={() => setEnabled(action.key, !action.enabled)}
                        >
                          {action.enabled ? "On" : "Off"}
                        </button>
                      </header>
                      {action.enabled && summary && <p>{summary}</p>}
                      {action.enabled && (
                        <form
                          className="brand-recipe-form brand-points-form"
                          data-action-form={action.key}
                          onSubmit={(event) => saveAction(event, action.key)}
                        >
                          <label htmlFor={`brand-points-${action.key}`}>
                            Points for everyone
                            <input
                              id={`brand-points-${action.key}`}
                              className="cfg-input"
                              type="number"
                              min="0"
                              step="1"
                              value={draft.points}
                              onChange={(event) => updateDraft(action.key, { points: event.target.value })}
                            />
                          </label>
                          <label htmlFor={`brand-max-${action.key}`}>
                            Most one card can earn
                            <input
                              id={`brand-max-${action.key}`}
                              className="cfg-input"
                              type="number"
                              min="0"
                              step="1"
                              value={draft.maxPoints}
                              onChange={(event) => updateDraft(action.key, { maxPoints: event.target.value })}
                            />
                          </label>
                          {screen.membershipTier && (draft.tiers || []).map((tier, index) => (
                            <div key={`${action.key}-tier-${index}`} data-action-tier={action.key}>
                              <label htmlFor={`brand-tier-name-${action.key}-${index}`}>
                                Membership tier
                                <input
                                  id={`brand-tier-name-${action.key}-${index}`}
                                  className="cfg-input"
                                  value={tier.tier}
                                  onChange={(event) => {
                                    const tiers = draft.tiers.map((row, rowIndex) => (
                                      rowIndex === index ? { ...row, tier: event.target.value } : row
                                    ));
                                    updateDraft(action.key, { tiers });
                                  }}
                                />
                              </label>
                              <label htmlFor={`brand-tier-points-${action.key}-${index}`}>
                                Points
                                <input
                                  id={`brand-tier-points-${action.key}-${index}`}
                                  className="cfg-input"
                                  type="number"
                                  min="0"
                                  step="1"
                                  value={tier.points}
                                  onChange={(event) => {
                                    const tiers = draft.tiers.map((row, rowIndex) => (
                                      rowIndex === index ? { ...row, points: event.target.value } : row
                                    ));
                                    updateDraft(action.key, { tiers });
                                  }}
                                />
                              </label>
                              <label htmlFor={`brand-tier-max-${action.key}-${index}`}>
                                Most one card can earn
                                <input
                                  id={`brand-tier-max-${action.key}-${index}`}
                                  className="cfg-input"
                                  type="number"
                                  min="0"
                                  step="1"
                                  value={tier.maxPoints}
                                  onChange={(event) => {
                                    const tiers = draft.tiers.map((row, rowIndex) => (
                                      rowIndex === index ? { ...row, maxPoints: event.target.value } : row
                                    ));
                                    updateDraft(action.key, { tiers });
                                  }}
                                />
                              </label>
                            </div>
                          ))}
                          {screen.membershipTier && (
                            <button
                              type="button"
                              className="btn btn-secondary"
                              onClick={() => updateDraft(action.key, { tiers: [...(draft.tiers || []), emptyTierDraft()] })}
                            >
                              Add a tier
                            </button>
                          )}
                          <button type="submit" className="btn" disabled={savingKey === action.key}>
                            {savingKey === action.key ? "Saving…" : "Save action"}
                          </button>
                        </form>
                      )}
                    </article>
                  );
                })}
              </div>
            </>
          )}
        </CfgSection>
      </div>
    </main>
  );
}

window.BrandPointsPage = BrandPointsPage;
