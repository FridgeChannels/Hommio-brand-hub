function AdminPlaceholderPage({ title, channel, sectionId, lead }) {
  const channelLabel = channel === "amazon" ? "Amazon" : "DTC";
  const meta = window.BrandAdminNav?.PLACEHOLDER_SECTION_META?.[sectionId];
  const description =
    lead ||
    meta?.lead ||
    `Placeholder for the ${channelLabel} channel. Wired into the logged-in hommio Admin — full behavior ships in a later release.`;
  return (
    <main className="admin-content">
      <div className="cfg-page">
        <CfgSection title={title} desc={description}>
          <p className="cfg-hint">
            Channel: <strong>{channelLabel}</strong>
            {" · "}
            Section: <code className="mono">{sectionId}</code>
          </p>
        </CfgSection>
      </div>
    </main>
  );
}

window.AdminPlaceholderPage = AdminPlaceholderPage;