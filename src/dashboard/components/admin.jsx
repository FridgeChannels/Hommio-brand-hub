// ============================================================
// FC Admin — sidebar navigation + configuration panels
// ============================================================
const { useState: useStateAdmin, useEffect: useEffectAdmin, useRef: useRefAdmin } = React;

const {
  ONBOARDING_SECTION,
  SESSION_KEY_COMPLETION_PENDING,
  OnboardingPage,
  useSetupProgress,
  openOnboarding,
  ensureOnboardingBackTarget,
  buildOnboardingNavGroup,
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

const BRAND_COLLECT_SECTION = { id: "brand-collect", label: "Brand" };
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

function withNavIcons(items) {
  return items.map((item) => ({
    ...item,
    icon: item.iconKey && I[item.iconKey] ? I[item.iconKey] : null,
  }));
}

function buildNavGroups(conn, setupProgress, channel) {
  const groups = brandNav().buildBrandAdminNavGroups({
    channel: channel === "amazon" ? "amazon" : "dtc",
    connections: conn,
    onboardingGroups: buildOnboardingNavGroup(setupProgress),
  });
  return groups.map((group) => ({
    ...group,
    items: withNavIcons(group.items),
  }));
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

function AdminNavItem({ item, active, onSelect }) {
  const className = `admin-nav-item${active ? " active" : ""}${item.locked ? " locked" : ""}${item.blocker ? " blocker" : ""}${item.indent ? " indent" : ""}`;
  const content = (
    <>
      {item.icon && <span className="admin-nav-icon" aria-hidden="true">{item.icon()}</span>}
      <span className="admin-nav-label">{item.label}</span>
      {item.progress && <span className="admin-nav-progress">{item.progress}</span>}
      {item.status && (
        <span
          className={`admin-nav-status ${item.status}`}
          aria-label={item.statusLabel}
        />
      )}
    </>
  );
  if (item.href) {
    return (
      <a
        className={className}
        href={item.href}
        title={item.locked ? item.lockHint : (item.statusLabel || undefined)}
      >
        {content}
      </a>
    );
  }
  return (
    <button
      type="button"
      className={className}
      title={item.locked ? item.lockHint : (item.statusLabel || undefined)}
      aria-disabled={item.locked || undefined}
      onClick={() => onSelect(item.id)}
    >
      {content}
    </button>
  );
}

function AdminSidebar({ section, onSectionChange, connections, setupProgress, productLine, channel, onChannelChange }) {
  const groups = buildNavGroups(
    { ...connections, productLine: productLine || "both" },
    setupProgress,
    channel,
  );
  return (
    <aside className="admin-sidebar">
      <div className="admin-sidebar-brand">
        <img className="admin-sidebar-logo" src="assets/hommio-logo.png" alt="hommio" />
        <div className="admin-sidebar-sub">Admin</div>
      </div>
      <ChannelToggle channel={channel} onChange={onChannelChange} />

      <nav className="admin-nav" aria-label="Admin navigation">
        {groups.map((group, gi) => (
          <div
            key={group.label || `group-${gi}`}
            className={`admin-nav-group${group.settings ? " settings" : ""}`}
          >
            {group.label && <div className="admin-nav-group-label">{group.label}</div>}
            {group.items.map((item) => (
              <AdminNavItem
                key={item.id}
                item={item}
                active={
                  item.id === ONBOARDING_SECTION.id
                    ? section === ONBOARDING_SECTION.id
                    : item.activeMatch
                      ? item.activeMatch.includes(section)
                      : section === item.id
                }
                onSelect={onSectionChange}
              />
            ))}
          </div>
        ))}
      </nav>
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
  const [amazonReady, setAmazonReady] = useStateAdmin(false);
  useEffectAdmin(() => {
    let stopped = false;
    fetch("/api/admin/connections", { credentials: "same-origin" })
      .then(async (res) => {
        if (!res.ok) return null;
        return res.json();
      })
      .then((body) => {
        if (!stopped && body) setTokiReady(Boolean(body.toki && body.toki.connected));
      })
      .catch(() => {});
    return () => { stopped = true; };
  }, [resolvedSection]);
  useEffectAdmin(() => {
    if (channel !== "amazon") return undefined;
    let stopped = false;
    fetch("/api/reorder/amazon-setup", { credentials: "same-origin" })
      .then(async (res) => (res.ok ? res.json() : null))
      .then((body) => {
        if (stopped || !body) return;
        const accounts = Array.isArray(body.sellingAccounts) ? body.sellingAccounts : [];
        setAmazonReady(accounts.some((account) => String(account.seller_id || account.sellerId || "").trim()));
      })
      .catch(() => {});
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
        {subItem(BRAND_COLLECT_SECTION.id, "Brand")}
        <div className="admin-nav-group-label">Connections</div>
        {subItem(SETTINGS_CONNECTIONS_SECTION.id, "Connections")}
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
        {channel === "amazon" && subItem(AMAZON_CONNECTION_SECTION.id, "Amazon", amazonReady ? "online" : "offline")}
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
  const [setupSkipped, setSetupSkipped] = useStateAdmin({});
  const setupAutoHandled = useRefAdmin(section === ONBOARDING_SECTION.id);
  const access = auth.user?.access ?? {};
  const configReadOnly = auth.loading ? false : access.canWriteConfig === false;
  const brandInfoReadOnly = auth.loading ? false : access.canWriteBrandInfo === false;

  const {
    connections,
    brandInfo,
    setupLoaded,
    setupProgress,
    refresh: refreshSetup,
  } = useSetupProgress({ authLoading: auth.loading, authUser: auth.user });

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
        if (!cancelled) setAuth({ loading: false, user });
      } catch {
        if (!cancelled) window.location.href = "/login";
      }
    })();
    return () => { cancelled = true; };
  }, []);

  useEffectAdmin(() => {
    if (auth.loading || !auth.user) return;
    setSetupSkipped({});
  }, [auth.loading, auth.user]);

  const nextSetupSection = computeNextSetupSection(brandInfo, connections, DASHBOARD_SECTION.id);

  useEffectAdmin(() => {
    if (!setupLoaded.brand || !setupLoaded.connections) return;
    if (!auth.user?.isFirstLogin || setupAutoHandled.current) return;
    setupAutoHandled.current = true;
    if (setupProgress.complete || section === ONBOARDING_SECTION.id) return;
    setSection(ONBOARDING_SECTION.id);
    openOnboarding(stepIdForSection(nextSetupSection));
  }, [auth.user?.isFirstLogin, section, setupLoaded.brand, setupLoaded.connections, setupProgress.complete, nextSetupSection]);

  const handleSectionChange = (nextSection) => {
    if (nextSection === ONBOARDING_SECTION.id) {
      setSection(ONBOARDING_SECTION.id);
      openOnboarding(stepIdForSection(nextSetupSection));
      return;
    }
    setSection(nextSection);
    window.history.replaceState({}, "", pathForSection(nextSection));
  };

  const handleChannelChange = (nextChannel) => {
    const normalized = nextChannel === "amazon" ? "amazon" : "dtc";
    brandNav().setStoredChannel(normalized);
    setChannel(normalized);
    if (normalized === "amazon" && (section === "points" || section === "membership")) {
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

  if (auth.loading) {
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
        connections={connections}
        setupProgress={setupProgress}
        productLine={auth.user?.customer?.product_line || "both"}
        channel={channel}
        onChannelChange={handleChannelChange}
      />
      <div className="admin-main">
        {section === DASHBOARD_SECTION.id
          ? <BrandDashboardPage channel={channel} />
          : section === ORDERS_DELIVERY_SECTION.id
          ? <BrandOrdersPage channel={channel} onOpenBatches={openOrderBatches} />
          : section === "batches"
          ? <BrandBatchesPage channel={channel} />
          : section === "campaigns"
          ? <BrandCampaignsPage channel={channel} onOpenEditor={openCampaignEditor} />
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
          ? <BrandQuikrPage channel={channel} />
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
  ReactDOM.createRoot(document.getElementById("root")).render(<AdminApp />);
}
bootAdminApp();
