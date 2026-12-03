import React, { useEffect, useState } from "react";
export function FeaturedProductList({ channel }) {
  const [catalog, setCatalog] = useState(null),
    [selected, setSelected] = useState([]),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState({});
  const url = "/api/admin/for-you?channel=" + encodeURIComponent(channel);
  useEffect(() => {
    const abort = new AbortController();
    fetch(url, { signal: abort.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error();
        return r.json();
      })
      .then((data) => {
        setCatalog(data.products);
        setSelected(data.selected);
        setBanner(data.banner || {});
      })
      .catch(() => {
        if (!abort.signal.aborted)
          setNotice("Could not load the featured list.");
      });
    return () => abort.abort();
  }, [url]);
  async function publish() {
    setBusy(true);
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          selected,
          banner: banner.title?.trim() ? banner : null,
        }),
      });
      setNotice(r.ok ? "Published." : "Could not publish this list.");
    } catch {
      setNotice("Could not publish this list.");
    } finally {
      setBusy(false);
    }
  }
  function move(index, by) {
    const next = selected.slice();
    [next[index], next[index + by]] = [next[index + by], next[index]];
    setSelected(next);
    setNotice("");
  }
  return (
    <section className="cfg-section">
      <h2>Featured on For You</h2>
      {catalog && (
        <>
          <ol>
            {selected.map((id, i) => (
              <li key={id}>
                {catalog.find((p) => p.id === id)?.title}
                <button
                  type="button"
                  disabled={busy || i === 0}
                  onClick={() => move(i, -1)}
                >
                  Move up
                </button>
                <button
                  type="button"
                  disabled={busy || i === selected.length - 1}
                  onClick={() => move(i, 1)}
                >
                  Move down
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setSelected(selected.filter((x) => x !== id));
                    setNotice("");
                  }}
                >
                  Remove
                </button>
              </li>
            ))}
          </ol>
          <select
            aria-label="Add featured product"
            disabled={busy}
            value=""
            onChange={(e) => {
              setSelected([...selected, e.target.value]);
              setNotice("");
            }}
          >
            <option value="">Add a product…</option>
            {catalog
              .filter((p) => !selected.includes(p.id))
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
          </select>
          <fieldset>
            <legend>Default banner</legend>
            {Object.entries({
              title: "Title",
              imageUrl: "Image URL",
              alt: "Image description",
              url: "Destination URL",
              background: "Background color",
            }).map(([field, label]) => (
              <label className="cfg-field" key={field}>
                {label}
                <input
                  value={banner[field] || ""}
                  disabled={busy}
                  onChange={(e) =>
                    setBanner({ ...banner, [field]: e.target.value })
                  }
                />
              </label>
            ))}
          </fieldset>
          <button type="button" disabled={busy} onClick={publish}>
            Publish For You
          </button>
        </>
      )}
      {notice && <p role="status">{notice}</p>}
    </section>
  );
}
