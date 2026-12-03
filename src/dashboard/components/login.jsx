// ============================================================
// FC Brand Dashboard — Sign in
// ============================================================
const { useState, useMemo, useEffect } = React;

function isEmailNotConfirmedError(message) {
  if (!message) return false;
  const lower = message.toLowerCase();
  return lower.includes("not confirmed") || lower.includes("email not verified");
}

function LoginPage() {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const rawReturn = params.get("redirectedFrom") || params.get("next") || "/brand/dashboard";
  const redirectedFrom = useMemo(() => {
    try {
      const target = new URL(rawReturn, window.location.origin);
      if (rawReturn.startsWith("/") && target.origin === window.location.origin && target.pathname !== "/login") {
        return target.pathname + target.search + target.hash;
      }
    } catch { /* Fall back to the brand dashboard for incomplete links. */ }
    return "/brand/dashboard";
  }, [rawReturn]);
  const initialError = params.get("error");

  useEffect(() => {
    const authParams = new URLSearchParams(window.location.search);
    if (authParams.has("token_hash")) {
      window.location.href = `/api/auth/callback?${authParams.toString()}`;
      return;
    }
    try {
      const target = new URL(redirectedFrom, window.location.origin);
      if (target.searchParams.has("token_hash")) {
        window.location.href = `/api/auth/callback?${target.searchParams.toString()}`;
      }
    } catch {
      // ignore invalid redirectedFrom
    }
  }, [redirectedFrom]);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(initialError);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Request failed");
      }

      window.location.href = redirectedFrom;
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="auth-page">
      <div className="auth-card">
        <div className="auth-brand">
          <img className="auth-brand-logo" src="/brand-ui-assets/hommio.png" alt="Hommio Brand Hub" />
          <h1>Brand sign in</h1>
          <p>Sign in to your Brand Hub.</p>
        </div>

        {error && <div className="cfg-alert warn" role="alert"><span>{error}</span></div>}

        <form className="auth-form" onSubmit={handleSubmit}>
          <label className="cfg-field">
            <span className="cfg-label">Email</span>
            <input
              className="cfg-input"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </label>
          <label className="cfg-field">
            <span className="cfg-label">Password</span>
            <input
              className="cfg-input"
              type="password"
              autoComplete="current-password"
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </label>
          <button type="submit" className="btn primary auth-submit" disabled={loading}>
            {loading ? "Working…" : "Sign in"}
          </button>
        </form>
      </div>
    </main>
  );
}

ReactDOM.createRoot(document.getElementById("root")).render(<LoginPage />);
