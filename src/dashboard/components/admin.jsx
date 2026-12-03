import { preloadDashboardPage, readDashboard } from "../lib/page-data.js";
// ============================================================
// FC Admin — sidebar navigation + configuration panels
// ============================================================
const { useState: useStateAdmin, useEffect: useEffectAdmin } = React;

const {
  ONBOARDING_SECTION,
  SESSION_KEY_COMPLETION_PENDING,
  OnboardingPage,
  useSetupProgress,
  openOnboarding,
  ensureOnboardingBackTarget,
  computeNextSetupSection,
  stepIdForSection,
  isOnboardingRoute,
} = window.WorkspaceSetup;

// 新版收入优先 Brand Dashboard
const DASHBOARD_SECTION = {
  id: "dashboard",
  label: "Dashboard",
};
const ORDERS_DELIVERY_SECTION = { id: "orders-delivery", label: "Orders" };
const REORDER_SECTION = { id: "reorder", label: "Reorder", href: "/reorder" };

// 旧版（mock 数据）Dashboard，保留为 dashboard_pre
const DASHBOARD_PRE_SECTION = {
  id: "dashboard-pre",
  label: "dashboard_pre",
};

const BRAND_COLLECT_SECTION = { id: "brand-collect", label: "Brand Identity" };
const PRODUCT_ADD_SECTION = { id: "product-add", label: "Products" };

const COUPON_CAMPAIGNS_SECTION = { id: "discounts", label: "Coupons" };
const SURVEY_CAMPAIGNS_SECTION = { id: "survey-campaigns", label: "Surveys" };
const SEGMENT_CONFIG_SECTION = { id: "segment-config", label: "Segment Coupons" };

const ACCOUNT_SECTION = { id: "account", label: "Account" };
const SHOPIFY_SECTION = { id: "shopify", label: "Shopify" };
const KLAVIYO_SECTION = { id: "klaviyo", label: "Klaviyo" };
const TOKI_SECTION = { id: "toki", label: "Toki" };
const AMAZON_CONNECTION_SECTION = { id: "amazon", label: "Amazon" };
const SETTINGS_CONNECTIONS_SECTION = { id: "settings-connections", label: "Connections" };
const TRACKING_SECTION = { id: "tracking", label: "Tracking" };

function brandNav() {
  return window.BrandAdminNav;
}

function isPlaceholderSection(section) {
  return Object.prototype.hasOwnProperty.call(brandNav().PLACEHOLDER_SECTION_META, section);
}

function parseSection() {
  const params = new URLSearchParams(window.location.search);
  return brandNav().parseAdminSectionPath(window.location.pathname, params, { isOnboardingRoute });
}

function pathForSection(section) {
  return brandNav().pathForAdminSection(section);
}

function ChannelToggle({ channel, onChange }) {
  return (
    <div className="admin-channel-toggle" role="group" aria-label="Sales channel">
      <button
        type="button"
        className={`admin-channel-toggle-btn${channel === "dtc" ? " active" : ""}`}
        aria-pressed={channel === "dtc"}
        onClick={() => onChange("dtc")}
      >
        DTC
      </button>
      <button
        type="button"
        className={`admin-channel-toggle-btn${channel === "amazon" ? " active" : ""}`}
        aria-pressed={channel === "amazon"}
        onClick={() => onChange("amazon")}
      >
        Amazon
      </button>
    </div>
  );
}

function AdminSidebar({ section, onSectionChange, channel, onChannelChange }) {
  const groups = brandNav().buildBrandAdminNavGroups({ channel });
  const matches = item => item.id === section || item.activeMatch?.includes(section);
  const [collapsedGroups, setCollapsedGroups] = useStateAdmin({});
  const [mobileOpen, setMobileOpen] = useStateAdmin(true);

  const toggleGroup = label => {
    setCollapsedGroups(current => ({ ...current, [label]: !current[label] }));
  };

  const link = (event, id) => {
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    onSectionChange(id);
  };
  return (
    <aside className="admin-sidebar hub-sidebar">
      <div className="admin-sidebar-brand">
        <img className="admin-sidebar-logo" src="assets/hommio-logo.png" alt="hommio Brand Hub" />
        <button className="btn hub-menu-toggle" aria-expanded={mobileOpen} aria-controls="hub-nav" onClick={() => setMobileOpen(!mobileOpen)}>Menu</button>
      </div>
      <ChannelToggle channel={channel} onChange={onChannelChange} />
      <nav id="hub-nav" className={`admin-nav hub-nav${mobileOpen ? " is-open" : ""}`} aria-label="Admin navigation">
        {groups.map((group, index) => {
          const direct = group.items.length === 1;
          const open = !collapsedGroups[group.label];
          const heading = <>
            <span className="hub-nav-number" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
            <span className="hub-nav-name">{group.label}</span>
            {!direct && <span className={`hub-chevron${open ? " open" : ""}`} aria-hidden="true"><I.chevDown /></span>}
          </>;
          return <div key={group.label} role="group" aria-label={group.label} className="hub-group">
            {direct ? <a className="hub-group-head" href={pathForSection(group.items[0].id)} aria-current={matches(group.items[0]) ? "page" : undefined}
              onClick={event => link(event, group.items[0].id)}>{heading}</a>
              : <button type="button" className="hub-group-head" aria-label={group.label} aria-expanded={open} aria-controls={`nav-${group.label}`}
                onClick={() => toggleGroup(group.label)}>{heading}</button>}
            {!direct && <div className="hub-subnav" id={`nav-${group.label}`} hidden={!open}>
              {group.items.map(item => <a key={item.id} className="admin-nav-item" href={pathForSection(item.id)}
                aria-current={matches(item) ? "page" : undefined} onClick={event => link(event, item.id)}>{item.label}</a>)}
            </div>}
          </div>;
        })}
      </nav>
      <a className="hub-setup-link" href="/setup-status" aria-current={section === "setup-status" ? "page" : undefined}
        onClick={event => link(event, "setup-status")}><I.navSurveys /><span>Setup Status</span><span aria-hidden="true">›</span></a>
    </aside>
  );
}

function SettingsPage({ section, user, connections, onSubChange, onLogout, readOnly, brandInfoReadOnly, channel }) {
  const dtcConnectionSections = new Set([SHOPIFY_SECTION.id, KLAVIYO_SECTION.id, TOKI_SECTION.id]);
  const resolvedSection = channel === "amazon" && dtcConnectionSections.has(section)
    ? SETTINGS_CONNECTIONS_SECTION.id
    : channel !== "amazon" && section === AMAZON_CONNECTION_SECTION.id
    ? SETTINGS_CONNECTIONS_SECTION.id
    : section;
  const [tokiReady, setTokiReady] = useStateAdmin(false);
  const [amazonReady, setAmazonReady] = useStateAdmin(null);
  useEffectAdmin(() => {
    let stopped = false;
    if (channel === "amazon") return;
    readDashboard("/api/admin/connections", { credentials: "same-origin" })
      .then(async (res) => {
        if (!res.ok) return null;
        return res.json();
      })
      .then((body) => {
        if (!stopped && body) setTokiReady(Boolean(body.toki && body.toki.connected));
      })
      .catch(() => {});
    return () => { stopped = true; };
  }, [resolvedSection, channel]);
  useEffectAdmin(() => {
    if (channel !== "amazon") return undefined;
    let stopped = false;
    readDashboard("/api/reorder/amazon-setup", { credentials: "same-origin" })
      .then(async (res) => (res.ok ? res.json() : null))
      .then((body) => {
        if (stopped) return;
        if (!body) { setAmazonReady("unknown"); return; }
        const accounts = Array.isArray(body.sellingAccounts) ? body.sellingAccounts : [];
        setAmazonReady(accounts.some((account) => String(account.seller_id || account.sellerId || "").trim()));
      })
      .catch(() => { if (!stopped) setAmazonReady("unknown"); });
    return () => { stopped = true; };
  }, [channel]);
  const subItem = (sec, label, status, icon = null) => (
    <button
      type="button"
      className={`admin-nav-item${sec === resolvedSection ? " active" : ""}${status ? " indent" : ""}`}
      onClick={() => onSubChange(sec)}
    >
      {icon && <span className="accounts-nav-brand-icon">{icon}</span>}
      <span className="admin-nav-label">{label}</span>
      {status && <span className={`admin-nav-status ${status}`} />}
    </button>
  );

  return (
    <div className="accounts-layout">
      <aside className="accounts-subnav" aria-label="Settings navigation">
        {subItem(BRAND_COLLECT_SECTION.id, "Brand Identity")}
        {subItem(SETTINGS_CONNECTIONS_SECTION.id, "Integrations")}
        {channel !== "amazon" && subItem(
          SHOPIFY_SECTION.id,
          "Shopify",
          connections.shopifyReady ? "online" : "offline",
          <I.shopify size={18} />,
        )}
        {channel !== "amazon" && subItem(
          KLAVIYO_SECTION.id,
          "Klaviyo",
          connections.klaviyoReady ? "online" : "offline",
          <I.klaviyo height={12} />,
        )}
        {channel !== "amazon" && subItem(TOKI_SECTION.id, "Toki", tokiReady ? "online" : "offline", <I.toki size={18} />)}
        {channel === "amazon" && subItem(AMAZON_CONNECTION_SECTION.id, "Amazon", amazonReady === true ? "online" : "offline")}
        {subItem(ACCOUNT_SECTION.id, "Account")}
        {subItem(TRACKING_SECTION.id, "Tracking")}
      </aside>
      <main className="admin-content accounts-body">
        {resolvedSection === BRAND_COLLECT_SECTION.id
          ? <BrandCollectPage readOnly={brandInfoReadOnly} />
          : resolvedSection === ACCOUNT_SECTION.id
          ? <FcAccountView user={user} onLogout={onLogout} />
          : resolvedSection === TRACKING_SECTION.id
          ? <BrandTrackingPage channel={channel} />
          : resolvedSection === SETTINGS_CONNECTIONS_SECTION.id || resolvedSection === AMAZON_CONNECTION_SECTION.id
          ? <BrandConnectionsPage
              section={resolvedSection === AMAZON_CONNECTION_SECTION.id ? "amazon" : "settings-connections"}
              channel={channel}
              amazonReady={amazonReady}
              shopifyReady={Boolean(connections && connections.shopifyReady)}
              klaviyoReady={Boolean(connections && connections.klaviyoReady)}
              onTokiConnected={setTokiReady}
            />
          : resolvedSection === TOKI_SECTION.id
          ? <BrandConnectionsPage
              section="toki"
              channel={channel}
              shopifyReady={Boolean(connections && connections.shopifyReady)}
              klaviyoReady={Boolean(connections && connections.klaviyoReady)}
              onTokiConnected={setTokiReady}
            />
          : <BrandConfigPage section={resolvedSection} readOnly={readOnly} />}
      </main>
    </div>
  );
}

function placeholderTitle(sectionId) {
  const meta = brandNav().PLACEHOLDER_SECTION_META[sectionId];
  return meta?.title || sectionId;
}

function FcAccountView({ user, onLogout }) {
  const name = user?.customer?.nickname || user?.customer?.email || user?.authUser?.email || "—";
  const email = user?.customer?.email || user?.authUser?.email || "—";
  return (
    <div className="cfg-page">
      <CfgSection title="Account" desc="hommio sign-in. Amazon selling accounts are configured in Reorder → Amazon setup.">
        <div className="cfg-form grid grid-2">
          <label className="cfg-field">
            <span className="cfg-label">Name</span>
            <div className="cfg-static-value">{name}</div>
          </label>
          <label className="cfg-field">
            <span className="cfg-label">Email</span>
            <div className="cfg-static-value mono">{email}</div>
          </label>
        </div>
        <CfgActions>
          <button type="button" className="btn" onClick={onLogout}>Log out</button>
        </CfgActions>
      </CfgSection>
    </div>
  );
}

function AdminApp() {
  const [section, setSection] = useStateAdmin(parseSection);
  const [channel, setChannel] = useStateAdmin(() => brandNav().getStoredChannel());
  const [auth, setAuth] = useStateAdmin({ loading: true, user: null });
  const [insertsReady, setInsertsReady] = useStateAdmin(() =>
    (section !== ORDERS_DELIVERY_SECTION.id && section !== "batches") || new URLSearchParams(window.location.search).has("code")
  );
  const [setupSkipped, setSetupSkipped] = useStateAdmin({});
  const access = auth.user?.access ?? {};
  const configReadOnly = auth.loading || access.canWriteConfig === false;
  const brandInfoReadOnly = auth.loading ? false : access.canWriteBrandInfo === false;

  const {
    connections,
    brandInfo,
    setupProgress,
    refresh: refreshSetup,
  } = useSetupProgress({
    authLoading: auth.loading,
    needsBrand: section === ONBOARDING_SECTION.id,
    authUser: section === ONBOARDING_SECTION.id || brandNav().SETTINGS_SECTION_IDS.has(section) ? auth.user : null,
  });

  useEffectAdmin(() => {
    if (section === ONBOARDING_SECTION.id) setSetupSkipped({});
  }, [section]);

  useEffectAdmin(() => {
    const syncSectionFromHistory = () => setSection(parseSection());
    window.addEventListener("popstate", syncSectionFromHistory);
    return () => window.removeEventListener("popstate", syncSectionFromHistory);
  }, []);

  useEffectAdmin(() => {
    if (window.location.pathname !== "/brand-config") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("section") !== "campaigns") return;
    params.set("section", COUPON_CAMPAIGNS_SECTION.id);
    window.history.replaceState({}, "", `/brand-config?${params.toString()}`);
  }, []);

  useEffectAdmin(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.has("code")) {
      window.location.href = `/api/auth/callback?${params.toString()}`;
      return;
    }

    // Inserts verify the session and load the first rows together. Read onboarding status afterwards.
    if (!insertsReady) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/auth/me");
        if (!res.ok) {
          params.delete("code");
          params.delete("state");
          const qs = params.toString();
          const redirectTo = `${window.location.pathname}${qs ? `?${qs}` : ""}`;
          window.location.href = `/login?redirectedFrom=${encodeURIComponent(redirectTo)}`;
          return;
        }
        const user = await res.json();
        if (cancelled) return;
        if (user.isFirstLogin && parseSection() === DASHBOARD_SECTION.id) {
          window.history.replaceState({}, "", pathForSection(SETTINGS_CONNECTIONS_SECTION.id));
          setSection(SETTINGS_CONNECTIONS_SECTION.id);
        }
        setAuth({ loading: false, user });
      } catch {
        if (!cancelled) window.location.href = "/login";
      }
    })();
    return () => { cancelled = true; };
  }, [insertsReady]);

  useEffectAdmin(() => {
    if (auth.loading || !auth.user) return;
    setSetupSkipped({});
  }, [auth.loading, auth.user]);

  const nextSetupSection = computeNextSetupSection(brandInfo, connections, DASHBOARD_SECTION.id);

  useEffectAdmin(() => {
    if (channel === "amazon" && ["points", "membership", "analytics-rewards"].includes(section)) {
      window.history.replaceState({}, "", pathForSection(DASHBOARD_SECTION.id));
      setSection(DASHBOARD_SECTION.id);
    } else if (section === ONBOARDING_SECTION.id && channel === "amazon") {
      window.history.replaceState({}, "", pathForSection(SETTINGS_CONNECTIONS_SECTION.id));
      setSection(SETTINGS_CONNECTIONS_SECTION.id);
    }
  }, [channel, section]);

  const handleSectionChange = (nextSection) => {
    if (nextSection === ONBOARDING_SECTION.id) {
      setSection(ONBOARDING_SECTION.id);
      openOnboarding(stepIdForSection(nextSetupSection));
      return;
    }
    setSection(nextSection);
    if (window.location.pathname + window.location.search !== pathForSection(nextSection)) {
      window.history.pushState({}, "", pathForSection(nextSection));
    }
  };

  const handleChannelChange = (nextChannel) => {
    const normalized = nextChannel === "amazon" ? "amazon" : "dtc";
    brandNav().setStoredChannel(normalized);
    setChannel(normalized);
    if (normalized === "amazon" && (section === "points" || section === "membership" || section === "analytics-rewards")) {
      handleSectionChange(DASHBOARD_SECTION.id);
    } else if (normalized === "amazon" && (section === "shopify" || section === "klaviyo" || section === "toki")) {
      handleSectionChange(SETTINGS_CONNECTIONS_SECTION.id);
    } else if (normalized === "dtc" && section === AMAZON_CONNECTION_SECTION.id) {
      handleSectionChange(SETTINGS_CONNECTIONS_SECTION.id);
    }
  };

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.href = "/login";
  };

  const openOrderBatches = (orderId) => {
    const id = String(orderId || "");
    window.history.replaceState({}, "", id ? `/batches?order=${encodeURIComponent(id)}` : "/batches");
    setSection("batches");
  };

  const openCampaigns = () => {
    window.history.replaceState({}, "", "/campaigns");
    setSection("campaigns");
  };

  const openCampaignEditor = (campaignId) => {
    const id = String(campaignId || "");
    window.history.replaceState({}, "", id ? `/campaign-editor?id=${encodeURIComponent(id)}` : "/campaign-editor");
    setSection("campaign-editor");
  };

  const dismissSetup = () => {
    window.sessionStorage.removeItem(SESSION_KEY_COMPLETION_PENDING);
    handleSectionChange(DASHBOARD_SECTION.id);
  };

  const skipSetupStep = (step) => {
    setSetupSkipped((current) => ({ ...current, [step]: true }));
  };

  const verifiesPageRead = [ORDERS_DELIVERY_SECTION.id, "batches", SEGMENT_CONFIG_SECTION.id].includes(section);
  if (auth.loading && (!verifiesPageRead || new URLSearchParams(window.location.search).has("code"))) {
    return (
      <div className="admin-app">
        <main className="admin-main admin-main-loading">
          <PageLoading />
        </main>
      </div>
    );
  }

  if (section === ONBOARDING_SECTION.id) {
    return (
      <OnboardingPage
        progress={setupProgress}
        skipped={setupSkipped}
        onSkipStep={skipSetupStep}
        onExit={dismissSetup}
        onRefresh={refreshSetup}
        brandInfoReadOnly={brandInfoReadOnly}
        configReadOnly={configReadOnly}
      />
    );
  }

  return (
    <div className="admin-app">
      <AdminSidebar
        section={section}
        onSectionChange={handleSectionChange}
        channel={channel}
        onChannelChange={handleChannelChange}
      />
      <div className="admin-main">
        {section === "setup-status"
          ? <BrandSetupStatusPage key={channel} channel={channel} onNavigate={handleSectionChange} />
          : brandNav().analyticsBoard(section)
          ? <BrandDashboardPage key={channel} channel={channel} board={brandNav().analyticsBoard(section)} />
          : section === ORDERS_DELIVERY_SECTION.id
          ? <BrandOrdersPage key={channel} channel={channel} onLoaded={setInsertsReady} onOpenBatches={openOrderBatches} />
          : section === "batches"
          ? <BrandBatchesPage key={channel} channel={channel} onLoaded={setInsertsReady} />
          : section === "campaigns" || section === "preview-publish"
          ? <BrandCampaignsPage key={channel} channel={channel} review={section === "preview-publish"} onOpenEditor={openCampaignEditor} />
          : section === "campaign-editor"
          ? <BrandCampaignEditorPage channel={channel} onOpenCampaigns={openCampaigns} />
          : section === "recipes"
          ? <BrandRecipesPage channel={channel} />
          : section === "community"
          ? <BrandCommunityPage channel={channel} />
          : section === SURVEY_CAMPAIGNS_SECTION.id
          ? <BrandSurveysPage channel={channel} />
          : section === COUPON_CAMPAIGNS_SECTION.id
          ? <BrandCouponsPage channel={channel} />
          : section === "points"
          ? <BrandPointsPage channel={channel} />
          : section === "membership"
          ? <BrandMembershipPage channel={channel} />
          : section === "quikr"
          ? <BrandQuikrPage channel={channel} readOnly={configReadOnly} />
          : section === DASHBOARD_PRE_SECTION.id
          ? <DashboardPage />
          : section === PRODUCT_ADD_SECTION.id
          ? <BrandProductsPage channel={channel} />
          : brandNav().SETTINGS_SECTION_IDS.has(section)
          ? (
            <SettingsPage
              section={section}
              user={auth.user}
              connections={connections}
              onSubChange={handleSectionChange}
              onLogout={handleLogout}
              readOnly={configReadOnly}
              brandInfoReadOnly={brandInfoReadOnly}
              channel={channel}
            />
          )
          : isPlaceholderSection(section)
          ? (
            <AdminPlaceholderPage
              title={placeholderTitle(section)}
              channel={channel}
              sectionId={section}
              lead={section === "hommio-intelligence" ? brandNav().PLACEHOLDER_SECTION_META["hommio-intelligence"].lead : undefined}
            />
          )
          : (
            <main className="admin-content">
              {section === SEGMENT_CONFIG_SECTION.id
                ? <SegmentConfigPage readOnly={configReadOnly} />
                : <BrandConfigPage section={section} readOnly={configReadOnly} />}
            </main>
          )}
      </div>
    </div>
  );
}

function bootAdminApp() {
  if (!window.BrandAdminNav) {
    window.requestAnimationFrame(bootAdminApp);
    return;
  }
  ensureOnboardingBackTarget();
  if (!new URLSearchParams(location.search).has("code")) preloadDashboardPage(parseSection(), brandNav().getStoredChannel());
  ReactDOM.createRoot(document.getElementById("root")).render(<AdminApp />);
}
bootAdminApp();
