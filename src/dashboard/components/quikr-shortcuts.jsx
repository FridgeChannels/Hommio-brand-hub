import { readDashboard } from "../lib/page-data.js";

const source = {
  products: "This card's published products",
  coupons: "This card's coupon wallet",
  subscription: "Customer subscription portal",
  tracking: "Customer order tracking",
  support: "Order support",
};

function ShortcutForm({ item, channel, onSave, readOnly }) {
  const [label, setLabel] = React.useState(item.label);
  const [url, setUrl] = React.useState(item.url || "");
  const [saving, setSaving] = React.useState(false);
  const [feedback, setFeedback] = React.useState("");
  const external = item.id !== "products" && item.id !== "coupons";
  async function submit(event) {
    event.preventDefault();
    if (saving || readOnly) return;
    setSaving(true);
    setFeedback("");
    try {
      const response = await readDashboard("/api/admin/quikr", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save-shortcut",
          channel,
          id: item.id,
          label,
          url,
        }),
      });
      const body = await response.json();
      if (!response.ok)
        throw new Error(body.error || "Could not save shortcut.");
      onSave(body.shortcuts.find((row) => row.id === item.id));
      setFeedback("Saved");
    } catch (error) {
      setFeedback(error.message || "Could not save shortcut.");
    } finally {
      setSaving(false);
    }
  }
  return (
    <form
      className="brand-list-card brand-campaign-form"
      aria-label={source[item.id]}
      onSubmit={submit}
    >
      <h4>{source[item.id]}</h4>
      <label>
        Button label
        <input
          className="cfg-input"
          readOnly={readOnly}
          maxLength={60}
          required
          value={label}
          onChange={(e) => {
            setFeedback("");
            setLabel(e.target.value);
          }}
        />
      </label>
      {external && (
        <label>
          Customer page URL
          <input
            className="cfg-input"
            type="url"
            placeholder="https://"
            readOnly={readOnly}
            maxLength={2048}
            value={url}
            onChange={(e) => {
              setFeedback("");
              setUrl(e.target.value);
            }}
          />
        </label>
      )}
      <button type="submit" className="btn" disabled={saving || readOnly}>
        {saving ? "Saving…" : "Save shortcut"}
      </button>
      {feedback && <p role="status">{feedback}</p>}
    </form>
  );
}
export function QuikrShortcuts({ channel, readOnly }) {
  const [items, setItems] = React.useState(null);
  const [error, setError] = React.useState("");
  const [attempt, setAttempt] = React.useState(0);
  React.useEffect(() => {
    let current = true;
    setError("");
    readDashboard(
      "/api/admin/quikr?channel=" +
        encodeURIComponent(channel) +
        "&view=shortcuts",
    )
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Could not load shortcuts.");
        if (current) setItems(data.shortcuts);
      })
      .catch((err) => {
        if (current) setError(err.message);
      });
    return () => {
      current = false;
    };
  }, [channel, attempt]);
  return (
    <section className="brand-box" aria-label="Consumer shortcuts">
      <h3>Consumer shortcuts</h3>
      <p>
        These five buttons appear on cards in this channel. Products and coupons
        open on the card. For the three service buttons, publish a
        customer-facing page or leave the URL blank to show that the service is
        unavailable.
      </p>
      {error ? (
        <p role="alert">
          {error}{" "}
          <button
            type="button"
            className="btn"
            onClick={() => setAttempt((n) => n + 1)}
          >
            Retry
          </button>
        </p>
      ) : !items ? (
        <p>Loading shortcuts…</p>
      ) : (
        items.map((item) => (
          <ShortcutForm
            key={item.id}
            item={item}
            readOnly={readOnly}
            channel={channel}
            onSave={(saved) =>
              setItems((current) =>
                current.map((row) => (row.id === saved.id ? saved : row)),
              )
            }
          />
        ))
      )}
    </section>
  );
}
