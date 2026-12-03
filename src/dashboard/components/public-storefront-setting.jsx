import React, { useEffect, useState } from "react";

export function PublicStorefrontSetting() {
  const [domain, setDomain] = useState(""),
    [origin, setOrigin] = useState("");
  const [busy, setBusy] = useState(true),
    [notice, setNotice] = useState("");
  useEffect(() => {
    const abort = new AbortController();
    fetch("/api/admin/storefront", { signal: abort.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error();
        const data = await r.json();
        setDomain(data.domain);
        setOrigin(data.origin);
      })
      .catch(() => {
        if (!abort.signal.aborted) setNotice("Could not load the storefront.");
      })
      .finally(() => {
        if (!abort.signal.aborted) setBusy(false);
      });
    return () => abort.abort();
  }, []);
  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setNotice("");
    try {
      const r = await fetch("/api/admin/storefront", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ domain }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || "Could not save.");
      setDomain(data.domain);
      setOrigin(data.origin);
      setNotice(
        data.domain ? "Verified and saved." : "Storefront embedding disabled.",
      );
    } catch (e) {
      setNotice(e.message || "Could not save.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="cfg-section" onSubmit={save}>
      <h2>Shopify product embed</h2>
      <label>
        Store domain{" "}
        <input
          value={domain}
          placeholder="your-store.myshopify.com"
          onChange={(e) => setDomain(e.target.value)}
          disabled={busy}
        />
      </label>
      <p>
        Product links on the verified storefront can show live Shopify images,
        prices and options. Clear the domain to open all links directly.
      </p>
      {origin && <p>Verified storefront: {origin}</p>}
      <button className="btn" type="submit" disabled={busy}>
        Save storefront
      </button>
      {notice && <p role="status">{notice}</p>}
    </form>
  );
}
