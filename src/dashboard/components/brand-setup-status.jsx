import { readDashboard } from "../lib/page-data.js";
import { setupTasks } from "../lib/setup-status.js";

async function readStatus(url, signal) {
  const response = await readDashboard(url, { credentials: "same-origin", cache: "no-store", signal });
  if (!response.ok) throw new Error("Setup status unavailable");
  return response.json();
}

function BrandSetupStatusPage({ channel, onNavigate }) {
  const [facts, setFacts] = React.useState(null);
  const [attempt, setAttempt] = React.useState(0);
  React.useEffect(() => {
    const controller = new AbortController();
    readStatus(`/api/admin/setup-status?channel=${channel}`, controller.signal)
      .catch(() => ({}))
      .then(data => { if (!controller.signal.aborted) setFacts(data); });
    return () => controller.abort();
  }, [channel, attempt]);

  const tasks = facts ? setupTasks(channel, facts) : [];
  const next = tasks.find(task => !task.ready && task.status !== "Unknown" && !["toki", "quikr"].includes(task.section));
  return (
    <main className="admin-content setup-status-page">
      <div className="cfg-page">
        <CfgSection title="Setup Status" desc={`${channel === "amazon" ? "Amazon" : "DTC"} connections, resources and publication status.`}
          action={<button className="btn" disabled={!facts} onClick={() => { setFacts(null); setAttempt(n => n + 1); }}>Refresh</button>}>
          {!facts ? <PageLoading /> : <>
            {next && <div className="setup-next">
              <div><span className="setup-caption">Next step</span><strong>{next.section === "settings-connections" ? "Review your integrations" : next.label}</strong></div>
              <button className="btn" onClick={() => onNavigate(next.section)}>Open {next.section === "settings-connections" ? "Integrations" : next.label}</button>
            </div>}
            {tasks.some(task => task.status === "Unknown") && <p role="status">Some checks are unavailable. Refresh to try again.</p>}
            <table className="setup-tasks">
              <thead><tr><th scope="col">Configuration task</th><th scope="col">Status</th><th scope="col">Impact</th></tr></thead>
              <tbody>{tasks.map(task => <tr key={task.label}>
                <th scope="row"><a href={window.BrandAdminNav.pathForAdminSection(task.section)}>{task.label}</a></th>
                <td><span className={`cfg-pill ${task.ready ? "pos" : "neutral"}`}><span className="d" />{task.status}</span></td>
                <td>{task.impact}</td>
              </tr>)}</tbody>
            </table>
          </>}
        </CfgSection>
      </div>
    </main>
  );
}

window.BrandSetupStatusPage = BrandSetupStatusPage;
