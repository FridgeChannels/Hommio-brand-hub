import { randomUUID } from "node:crypto";
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const timeoutMs = 5000;
const failuresToAlert = 2;

async function readState(statePath) {
  try {
    const state = JSON.parse(await readFile(statePath, "utf8"));
    if (!Number.isInteger(state.failures) || typeof state.unavailable !== "boolean" || !Array.isArray(state.pending)) {
      throw new Error("Invalid readiness state");
    }
    return state;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return { failures: 0, unavailable: false, pending: [] };
  }
}

async function saveState(path, state) {
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, JSON.stringify(state), { flag: "wx", mode: 0o600 });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}

async function probe(url, request) {
  let httpStatus = null;
  try {
    const response = await request(url, {
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
    httpStatus = response.status;
    if (httpStatus === 200) {
      return { ready: (await response.json())?.status === "ready", httpStatus };
    }
    await response.body?.cancel();
  } catch {
    // Treat transport failures and non-JSON health pages as failed checks.
  }
  return { ready: false, httpStatus };
}

async function deliver(url, event, request) {
  try {
    const response = await request(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Idempotency-Key": event.id },
      body: JSON.stringify(event),
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
    });
    await response.body?.cancel();
    return response.ok;
  } catch {
    return false;
  }
}

export async function checkReadiness({ readinessUrl, alertUrl, statePath, target }, request = fetch) {
  const state = await readState(statePath);
  const { ready, httpStatus } = await probe(readinessUrl, request);
  state.failures = ready ? 0 : Math.min(failuresToAlert, state.failures + 1);
  const unavailable = !ready && (state.unavailable || state.failures === failuresToAlert);
  if (state.unavailable !== unavailable) {
    state.unavailable = unavailable;
    state.pending.push({
      id: randomUUID(),
      target,
      status: unavailable ? "unavailable" : "recovered",
      observedAt: new Date().toISOString(),
      httpStatus,
    });
  }
  // Persist before delivery so a restart can retry the same event identifier.
  await saveState(statePath, state);
  while (state.pending.length && await deliver(alertUrl, state.pending[0], request)) {
    state.pending.shift();
    await saveState(statePath, state);
  }
  return { pending: state.pending.length };
}

async function main() {
  const config = {
    readinessUrl: process.env.HOMMIO_DTC_READINESS_URL,
    alertUrl: process.env.HOMMIO_DTC_ALERT_URL,
    statePath: process.env.HOMMIO_DTC_READINESS_STATE_FILE,
    target: process.env.HOMMIO_DTC_READINESS_TARGET,
  };
  if (!config.statePath || !/^[a-z0-9][a-z0-9_.-]{0,79}$/i.test(config.target ?? "") ||
      ![config.readinessUrl, config.alertUrl].every(url => /^https?:\/\//i.test(url ?? "") && URL.canParse(url))) {
    console.error("Configure HOMMIO_DTC_READINESS_URL, HOMMIO_DTC_ALERT_URL, HOMMIO_DTC_READINESS_STATE_FILE and HOMMIO_DTC_READINESS_TARGET.");
    process.exitCode = 1;
    return;
  }
  const { pending } = await checkReadiness(config);
  if (pending) {
    console.error("DTC readiness notifications awaiting delivery", { target: config.target, pending });
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => {
    console.error("Could not complete the DTC readiness check. Check the monitor state file and its permissions.");
    process.exitCode = 1;
  });
}
