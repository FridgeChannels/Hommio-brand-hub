// ============================================================
// FC consumer tap — auto Shopify Customer Account OAuth
// ============================================================
const { useState, useEffect, useMemo, useCallback } = React;

function parseTapSn() {
  const pathMatch = window.location.pathname.match(/^\/tap\/([A-Za-z0-9-]+)$/);
  if (pathMatch) return pathMatch[1].toUpperCase();

  const params = new URLSearchParams(window.location.search);
  return params.get("sn")?.trim().toUpperCase() ?? "";
}

const unlinkFailed = "Your account couldn’t be disconnected. Please try again.";
class TapFeedback extends Error {}

function formatOAuthError(message) {
  if (message === "magnet_already_bound" || message === "This magnet is already linked to another Shopify account.") {
    return "This magnet is already linked to another Shopify account.";
  }
  return "Sign-in couldn’t finish. Open your magnet and try again.";
}

function buildConsumerReturnUrl(redirectedFrom, status, message, param = "shopify_login") {
  try {
    const target = new URL(redirectedFrom);
    if (target.protocol !== "http:" && target.protocol !== "https:") return null;
    for (const key of ["error", "error_description", "error_uri"]) target.searchParams.delete(key);
    target.searchParams.set(param, status);
    if (status === "error") target.searchParams.set("error", param === "shopify_unlink" ? unlinkFailed : formatOAuthError(message));
    return target.toString();
  } catch {
    return null;
  }
}

function buildOAuthStartUrl({ sn, shop, shopDomain, tagId, magnetId, redirectedFrom }) {
  const q = new URLSearchParams();
  if (sn) q.set("sn", sn);
  else if (shop || shopDomain) q.set("shop", shop || shopDomain);
  if (tagId) q.set("tag_id", tagId);
  if (magnetId) q.set("magnet_id", magnetId);
  if (redirectedFrom) q.set("redirectedFrom", redirectedFrom);
  return `/auth/shopify/customer/start?${q.toString()}`;
}

function buildShopifyUnlinkUrl({ sn, magnetId, redirectedFrom }) {
  const q = new URLSearchParams();
  if (sn) q.set("sn", sn);
  if (magnetId) q.set("magnet_id", magnetId);
  if (redirectedFrom) q.set("redirectedFrom", redirectedFrom);
  return `/auth/shopify/customer/unlink?${q.toString()}`;
}

function buildTapUnlinkUrl({ sn, magnetId, redirectedFrom }) {
  const q = new URLSearchParams();
  q.set("action", "unlink");
  if (magnetId) q.set("magnet_id", magnetId);
  if (redirectedFrom) q.set("redirectedFrom", redirectedFrom);
  const base = sn ? `/tap/${encodeURIComponent(sn)}` : "/tap";
  return `${base}?${q.toString()}`;
}

function parsePositiveInt(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function sessionMatchesTargetMagnet(me, targetMagnetId) {
  return targetMagnetId != null && me?.magnetId === targetMagnetId;
}

function sessionOwnsBoundMagnet(me, contextData) {
  return (
    contextData?.shopifyBound &&
    contextData.boundShopifyCustomerId &&
    me?.shopifyCustomerId === contextData.boundShopifyCustomerId
  );
}

function redirectConsumerLoginSuccess(redirectedFrom) {
  const target = buildConsumerReturnUrl(redirectedFrom, "success");
  if (target) window.location.replace(target);
  return Boolean(target);
}

function ReorderSurvey({ sn, survey, onComplete }) {
  const [phase, setPhase] = useState("ready");
  const [responseId, setResponseId] = useState("");
  const [answers, setAnswers] = useState({});
  const [error, setError] = useState("");
  const start = async () => {
    setPhase("starting"); setError("");
    try {
      const response = await fetch(`/api/reorder/consumer/${encodeURIComponent(sn)}/surveys/${survey.id}/start`, { method: "POST" });
      const data = await response.json();
      if (!response.ok || (data?.completed !== true && typeof data?.responseId !== "string")) throw new Error();
      if (data.completed === true) { onComplete(); return; }
      setResponseId(data.responseId); setPhase("answering");
    } catch { setError("The survey couldn’t open. Please try again."); setPhase("ready"); }
  };
  const choose = (question, optionId, checked) => setAnswers((current) => {
    if (question.type === "single_choice") return { ...current, [question.id]: optionId };
    const selected = Array.isArray(current[question.id]) ? current[question.id] : [];
    return { ...current, [question.id]: checked ? [...new Set([...selected, optionId])] : selected.filter((id) => id !== optionId) };
  });
  const submit = async () => {
    if (survey.questions.some(q => q.required && !answers[q.id]?.length)) {
      setError("Please answer each required question."); return;
    }
    setPhase("submitting"); setError("");
    try {
      const response = await fetch(`/api/reorder/consumer/${encodeURIComponent(sn)}/surveys/${survey.id}/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ responseId, answers }),
      });
      const data = await response.json();
      if (!response.ok || data?.submitted !== true) throw new Error();
      setPhase("complete");
    } catch { setError("We couldn’t confirm your submission. Your answers are still here."); setPhase("answering"); }
  };
  if (phase === "complete") return <div className="reorder-tap-survey is-complete"><strong>Thanks for sharing.</strong><button className="reorder-tap-link" onClick={onComplete}>Close</button></div>;
  if (phase !== "answering" && phase !== "submitting") return <div className="reorder-tap-survey"><strong>{survey.title}</strong>{survey.description && <span>{survey.description}</span>}<button className="reorder-tap-survey-start" disabled={phase === "starting"} onClick={start}>{phase === "starting" ? "Starting…" : "Share your preferences"}</button>{error && <small>{error}</small>}</div>;
  return <div className="reorder-tap-survey is-open"><strong>{survey.title}</strong>{survey.description && <span>{survey.description}</span>}{survey.questions.map((question, questionIndex) => <fieldset key={question.id}><legend>{questionIndex + 1}. {question.prompt}{question.required ? " *" : ""}</legend>{question.options.map((option) => <label key={option.id}><input type={question.type === "multiple_choice" ? "checkbox" : "radio"} name={question.id} value={option.id} checked={question.type === "multiple_choice" ? (answers[question.id] || []).includes(option.id) : answers[question.id] === option.id} onChange={(event) => choose(question, option.id, event.target.checked)} /> <span>{option.label}</span></label>)}</fieldset>)}{error && <small>{error}</small>}<button className="reorder-tap-survey-start" disabled={phase === "submitting"} onClick={submit}>{phase === "submitting" ? "Submitting…" : "Submit"}</button></div>;
}

function TapPage() {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const sn = useMemo(() => parseTapSn(), []);
  const shop = params.get("shop")?.trim() ?? "";
  const tagId = params.get("tag_id")?.trim() ?? "";
  const magnetId = params.get("magnet_id")?.trim() ?? "";
  const redirectedFrom = params.get("redirectedFrom")?.trim() ?? "";
  const action = params.get("action")?.trim() ?? "";
  const loginStatus = params.get("login");
  const loginError = params.get("error");
  const unlinkStatus = params.get("shopify_unlink");

  const [phase, setPhase] = useState("loading");
  const [error, setError] = useState(null);
  const [reorderExperience, setReorderExperience] = useState(null);
  const [showAllSavings, setShowAllSavings] = useState(false);
  const [copiedDiscountId, setCopiedDiscountId] = useState(null);
  const [surveyDismissed, setSurveyDismissed] = useState(false);
  const [shopDomain, setShopDomain] = useState(shop);
  const [shopifyAppHost, setShopifyAppHost] = useState(window.location.origin);

  const startOAuth = useCallback(
    (resolvedShopDomain, appHostOverride) => {
      const appHost = appHostOverride || shopifyAppHost;
      const postLoginRedirect = action === "unlink"
        ? `${appHost.replace(/\/$/, "")}${buildTapUnlinkUrl({ sn, magnetId, redirectedFrom })}`
        : redirectedFrom;

      window.location.replace(
        buildOAuthStartUrl({
          sn,
          shop,
          shopDomain: resolvedShopDomain,
          tagId,
          magnetId,
          redirectedFrom: postLoginRedirect,
        }),
      );
    },
    [sn, shop, tagId, magnetId, redirectedFrom, action, shopifyAppHost],
  );

  useEffect(() => {
    if (!redirectedFrom) return;
    if (action === "unlink") return;

    if (loginStatus === "success") {
      const target = buildConsumerReturnUrl(redirectedFrom, "success");
      if (target) window.location.replace(target);
      return;
    }

    if (loginStatus === "error") {
      const target = buildConsumerReturnUrl(
        redirectedFrom,
        "error",
        loginError,
      );
      if (target) window.location.replace(target);
    }
  }, [loginStatus, loginError, redirectedFrom, action]);

  useEffect(() => {
    if (!redirectedFrom) return;

    if (unlinkStatus === "success") {
      const target = buildConsumerReturnUrl(redirectedFrom, "success", undefined, "shopify_unlink");
      if (target) window.location.replace(target);
      return;
    }

    if (unlinkStatus === "error") {
      const target = buildConsumerReturnUrl(redirectedFrom, "error", undefined, "shopify_unlink");
      if (target) window.location.replace(target);
    }
  }, [unlinkStatus, redirectedFrom]);

  useEffect(() => {
    if (loginStatus === "success" && redirectedFrom && action !== "unlink") return;
    if (loginStatus === "error" && redirectedFrom && action !== "unlink") return;
    if (unlinkStatus === "success" && redirectedFrom) return;
    if (unlinkStatus === "error" && redirectedFrom) return;

    let cancelled = false;

    async function bootstrap() {
      setPhase("loading");
      setError(null);

      try {
        if (loginStatus === "error") {
          throw new TapFeedback(formatOAuthError(loginError));
        }
        if (unlinkStatus === "error") {
          throw new TapFeedback(unlinkFailed);
        }

        let resolvedShop = shop;
        let resolvedAppHost = shopifyAppHost;
        let contextData = null;

        if (sn) {
          const reorderRes = await fetch(`/api/reorder/consumer/${encodeURIComponent(sn)}`);
          if (reorderRes.ok) {
            const experience = await reorderRes.json();
            if (!cancelled) {
              setReorderExperience(experience);
              setPhase("reorder");
            }
            return;
          }
          const contextRes = await fetch(`/api/tap/context?sn=${encodeURIComponent(sn)}`);
          contextData = await contextRes.json();
          if (!contextRes.ok) {
            throw new Error();
          }
          resolvedShop = contextData.shopDomain;
          resolvedAppHost = contextData.shopifyAppHost || resolvedAppHost;
          if (!cancelled) setShopDomain(resolvedShop);
          if (contextData.shopifyAppHost && !cancelled) {
            setShopifyAppHost(contextData.shopifyAppHost);
          }
        } else if (!shop) {
          throw new Error("Missing magnet SN");
        }

        const targetMagnetId = contextData?.magnetId ?? parsePositiveInt(magnetId);

        let me = null;
        const meRes = await fetch("/api/consumer/me", { credentials: "include" });
        if (meRes.ok) {
          me = await meRes.json();
        }

        if (me && action === "unlink") {
          if (sessionMatchesTargetMagnet(me, targetMagnetId)) {
            window.location.replace(
              buildShopifyUnlinkUrl({
                sn,
                magnetId,
                redirectedFrom,
              }),
            );
            return;
          }
        } else if (me) {
          if (
            sessionMatchesTargetMagnet(me, targetMagnetId) ||
            sessionOwnsBoundMagnet(me, contextData)
          ) {
            if (redirectedFrom && redirectConsumerLoginSuccess(redirectedFrom)) {
              return;
            }
            throw new Error("Signed in, but no return URL was provided");
          }
        }

        if (contextData?.shopifyBound && action !== "unlink") {
          if (!sessionOwnsBoundMagnet(me, contextData)) {
            throw new TapFeedback(formatOAuthError("magnet_already_bound"));
          }
        }

        if (cancelled) return;
        startOAuth(resolvedShop, resolvedAppHost);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof TapFeedback ? err.message : "Your magnet couldn’t open. Please try again.");
          setPhase("failed");
        }
      }
    }

    bootstrap();
    return () => {
      cancelled = true;
    };
  }, [
    sn,
    shop,
    redirectedFrom,
    action,
    loginStatus,
    loginError,
    unlinkStatus,
    startOAuth,
  ]);

  if (phase === "loading") {
    return (
      <div className="tap-page tap-page-minimal">
        <div className="tap-loading">Loading…</div>
      </div>
    );
  }


  if (phase === "reorder" && reorderExperience) {
    if (reorderExperience.state === "invalid_fc") {
      return (
        <main className="tap-page reorder-tap-page">
          <section className="reorder-tap-shell">
            <p className="reorder-tap-eyebrow">FC Reorder</p>
            <h1>This FC link is not active.</h1>
            <p>The product experience may have been paused or retired.</p>
            {reorderExperience.fallback?.url && <a className="reorder-tap-secondary" href={reorderExperience.fallback.url} rel="noreferrer">Visit Seller Storefront</a>}
          </section>
        </main>
      );
    }
    const savings = reorderExperience.availableSavings || [];
    const displayedSavings = savings.length > 1 && !showAllSavings
      ? [reorderExperience.featuredDiscount].filter(Boolean)
      : savings;
    const copyCode = async (discount) => {
      if (!discount.claimCode) return;
      await navigator.clipboard.writeText(discount.claimCode);
      setCopiedDiscountId(discount.id);
      fetch(`/api/reorder/consumer/${encodeURIComponent(sn)}/discounts/${discount.id}/copied`, { method: "POST" }).catch(() => {});
    };
    return (
      <main className="tap-page reorder-tap-page">
        <section className="reorder-tap-shell">
          <div className="reorder-tap-brand">
            {reorderExperience.brand?.logoUrl && <img src={reorderExperience.brand.logoUrl} alt="" referrerPolicy="no-referrer" />}
            <span>{reorderExperience.brand?.name || "FC Reorder"}</span>
          </div>
          {reorderExperience.product?.imageUrl && <img className="reorder-tap-product" src={reorderExperience.product.imageUrl} alt="" referrerPolicy="no-referrer" />}
          <p className="reorder-tap-eyebrow">Reorder from {reorderExperience.amazon?.sellerLabel}</p>
          <h1>{reorderExperience.product?.name}</h1>
          {reorderExperience.showDiscounts && <div className="reorder-tap-savings">
            {displayedSavings.map((discount) => <div className="reorder-tap-saving" key={discount.id}>
              <strong>{discount.benefitSummary}</strong>
              <span>{discount.kind === "amazon_coupon" ? "Coupon available on Amazon" : discount.title}</span>
              {discount.claimCode && <div className="reorder-tap-code"><code>{discount.claimCode}</code><button onClick={() => copyCode(discount)}>{copiedDiscountId === discount.id ? "Copied" : "Copy Code"}</button></div>}
            </div>)}
            {savings.length > 1 && <button className="reorder-tap-link" onClick={() => setShowAllSavings((value) => !value)}>{showAllSavings ? "Show Featured saving" : `View all ${savings.length} savings`}</button>}
          </div>}
          {reorderExperience.primaryCta ? <a className="reorder-tap-primary" href={reorderExperience.primaryCta} rel="noreferrer">Buy on Amazon</a> : <p className="reorder-tap-unavailable">This Seller Offer is currently unavailable.</p>}
          {reorderExperience.fallback?.url && <a className="reorder-tap-secondary" href={reorderExperience.fallback.url} rel="noreferrer">Visit Seller Storefront</a>}
          {reorderExperience.survey && !surveyDismissed && <ReorderSurvey sn={sn} survey={reorderExperience.survey} onComplete={() => setSurveyDismissed(true)} />}
        </section>
      </main>
    );
  }

  return (
    <div className="tap-page">
      <div className="tap-card">
        <div className="tap-alert error">{error || "Could not start Shopify sign-in"}</div>
        <div className="tap-actions">
          {action !== "unlink" && !error?.includes("already linked") ? (
            <button
              type="button"
              className="tap-btn shopify"
              onClick={() => startOAuth(shopDomain)}
            >
              Sign in with Shopify
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

const root = ReactDOM.createRoot(document.getElementById("root"));
root.render(<TapPage />);
