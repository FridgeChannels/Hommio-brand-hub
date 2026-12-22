const { useState, useEffect } = React;

async function emailRequest(action, body) {
  const response = await fetch("/api/auth/" + action, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) {
    const error = new Error(data.error || "Please try again.");
    error.retry = data.retry;
    error.requestNewLink = data.requestNewLink;
    throw error;
  }
  return data;
}

export function EmailAccess({mode, token}) {
  const setupRequest = mode === "request-setup";
  const setup = mode === "setup";
  const forgot = mode === "forgot" || setupRequest;
  const invite = mode === "invite";
  const [detail, setDetail] = useState(null);
  const [accepted, setAccepted] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(null);
  const [requestNewLink, setRequestNewLink] = useState(false);
  const existing = detail?.existing && !detail.firstPassword;
  useEffect(() => {
    // Keep email proofs out of HTTP URLs, referrers and browser history.
    if (token) history.replaceState(null, "", "/login");
    if (invite) emailRequest("inspect", {token}).then(setDetail).catch(e => setError(e.message));
  }, []);
  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const password = form.get("password");
    if (!forgot && !existing && password !== form.get("confirm")) {
      setError("Passwords do not match.");
      return;
    }
    setError("");
    setBusy(true);
    try {
      const body = forgot ? {email:form.get("email")} : existing ? {token} : {token,password};
      if (mode === "reset" && retry) body.retry = retry;
      const result = await emailRequest(invite ? "accept" : mode, body);
      if (result.accepted) setAccepted(result.setup || true);
      else if (setup) {
        try {
          await emailRequest("login",{email:result.email,password});
          location.replace("/brand/settings/account");
        } catch { location.replace("/login?password=updated"); }
      }
      else if (forgot) setSent(true);
      else location.replace(invite ? "/brand/analytics" : "/login?password=updated");
    } catch (e) {
      if (mode === "reset") {
        if (e.retry) setRetry(e.retry);
        if (e.requestNewLink) setRequestNewLink(true);
      }
      setError(e.message);
    } finally { setBusy(false); }
  }
  const title = accepted ? "Invitation accepted" : sent ? "Check your email" : setupRequest ? "Set your first password" : forgot ? "Forgot password?" :
    invite ? "Join a workspace" : setup ? "Set your first password" : "Reset password";
  const description = accepted === "sent" ? "You joined " + detail.brand + ". Check " + detail.email + " for your password setup link." :
    accepted === "retry" ? "Your invitation was accepted. Request a password setup link to finish signing in." :
    sent && setupRequest ? "If your membership is ready for password setup, you’ll receive an email with a link." :
    setup ? "Choose a password to sign in to your Brand Hub account." :
    accepted ? "You joined " + detail.brand + ". Open Account in Brand Hub to access your workspace." : sent ? "If your account is eligible, you’ll receive a password reset link. Check your spam folder too." :
    forgot ? "Enter the email you use for Brand Hub." :
    invite ? detail ? "Join " + detail.brand + " as a Member. " + (existing ? "Accept this invitation to add the workspace to your account." : "Set a password to join this workspace and sign in.") :
      error ? "" : "Checking your invitation…" : requestNewLink ? "" : "Enter a new password that is different from your current password.";
  return <main className="auth-page">
    <div className="auth-card panel">
      <div className="auth-brand">
        <img className="auth-brand-logo" src="/brand-ui-assets/hommio.png" alt="Hommio Brand Hub" />
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {error && <div className="ui-notice error" role="alert">{error}</div>}
      {requestNewLink && <a className="auth-link" href="/login?forgot">Request a new reset link</a>}
      {!accepted && !sent && !requestNewLink && (!invite || detail) && <form className="auth-form" onSubmit={submit}>
        {(forgot || invite) && <label className="field"><span>Email</span>
          <input name="email" type="email" autoComplete="email" readOnly={invite} defaultValue={detail?.email} required maxLength={254}/>
        </label>}
        {!forgot && !existing && <label className="field"><span>New password</span>
          <input name="password" type="password" autoComplete="new-password"
            minLength={8} maxLength={256} required placeholder="At least 8 characters"/>
        </label>}
        {!forgot && !existing && <label className="field"><span>Confirm password</span>
          <input name="confirm" type="password" autoComplete="new-password" required/>
        </label>}
        <button type="submit" className="btn primary lg auth-submit" disabled={busy} aria-busy={busy}>
          {busy ? "Working…" : invite ? "Accept invitation" : setupRequest ? "Send setup link" : forgot ? "Send reset link" : setup ? "Set password and sign in" : "Reset password"}
        </button>
      </form>}
      {typeof accepted === "string" && <a className="auth-link" href="/login?setup">Request a new setup link</a>}
      <a className="auth-link auth-back" href={accepted === true ? "/brand/settings/account" : "/login"}>{accepted === true ? "Open Brand Hub" : "Back to sign in"}</a>
    </div>
  </main>;
}
