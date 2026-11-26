"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { deploymentRequest as api, readSourceFolder } from "@/lib/deployer";
import s from "./deployments.module.css";
import DNSPanel from "./DNSPanel";
import { SkeletonList } from '@/components/kit/Skeleton';
import { friendlyError } from '@/lib/friendlyError';

const terminal = new Set(["live", "retired", "failed", "cancelled", "expired"]);
const stages = [
  "queued",
  "validating",
  "building",
  "deploying",
  "verifying",
  "activating",
  "live",
];
const date = (value) =>
  value
    ? new Date(
        `${value}${/Z$|[+-]\d\d:\d\d$/.test(value) ? "" : "Z"}`,
      ).toLocaleString()
    : "—";

function Status({ value }) {
  return (
    <span className={s.status} data-status={value}>
      {value?.replaceAll("_", " ") || "unknown"}
    </span>
  );
}

function Confirmation({ confirmation, close, perform }) {
  const dialog = useRef(null);
  useEffect(() => {
    dialog.current.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      className={s.dialog}
      aria-labelledby="confirm-title"
      onCancel={close}
    >
      <h2 id="confirm-title">Confirm release action</h2>
      <p>{confirmation.text}</p>
      <div className={s.actions}>
        <button autoFocus onClick={close}>
          Keep current state
        </button>
        <button
          className={s.primary}
          onClick={() => {
            close();
            perform(confirmation.run);
          }}
        >
          Confirm
        </button>
      </div>
    </dialog>
  );
}

function RuntimeSettings({ config, changeConfig }) {
  return (
    <div className={s.formGrid}>
      <label>Service root directory<input value={config.root_directory ?? "."} onChange={(e) => changeConfig("root_directory", e.target.value)} placeholder="apps/web" /></label>
      <label>Next.js output<select value={config.next_output ?? "server"} onChange={(e) => changeConfig("next_output", e.target.value)}><option value="server">Server rendering</option><option value="static">Static export</option></select></label>
      <label>
        Memory (MB)
        <input
          type="number"
          min={128}
          max={2048}
          value={config.memory_mb ?? 512}
          onChange={(e) => changeConfig("memory_mb", Number(e.target.value))}
        />
      </label>
      <label>
        CPU cores
        <input
          type="number"
          min={0.1}
          max={2}
          step={0.1}
          value={config.cpus ?? 0.5}
          onChange={(e) => changeConfig("cpus", Number(e.target.value))}
        />
      </label>
      <label>
        Build timeout (seconds)
        <input
          type="number"
          min={30}
          max={1200}
          value={config.build_timeout ?? 600}
          onChange={(e) =>
            changeConfig("build_timeout", Number(e.target.value))
          }
        />
      </label>
      <label>
        Static build output
        <input
          value={config.output_directory ?? "dist"}
          onChange={(e) => changeConfig("output_directory", e.target.value)}
        />
      </label>
      <label>
        Expected health status
        <input
          type="number"
          min={200}
          max={299}
          value={config.expected_status ?? 200}
          onChange={(e) =>
            changeConfig("expected_status", Number(e.target.value))
          }
        />
      </label>
    </div>
  );
}

export default function DeploymentWorkspace({ embedded = false, workspaceFiles, workspaceName, requestedEnvironment, onState }) {
  const [apps, setApps] = useState([]);
  const [appId, setAppId] = useState("");
  const [app, setApp] = useState(null);
  const [capabilities, setCapabilities] = useState(null);
  const [releases, setReleases] = useState([]);
  const [releaseId, setReleaseId] = useState("");
  const [logs, setLogs] = useState([]);
  const [runtime, setRuntime] = useState(null);
  const [domains, setDomains] = useState([]);
  const [secrets, setSecrets] = useState([]);
  const [auditRows, setAuditRows] = useState([]);
  const [tab, setTab] = useState("Deployments");
  const [environment, setEnvironment] = useState("preview");
  const [files, setFiles] = useState(null);
  const [sourceLabel, setSourceLabel] = useState("");
  const [name, setName] = useState("");
  const [config, setConfig] = useState({
    framework: "auto",
    health_path: "/",
    port: 3000,
  });
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [confirmation, setConfirmation] = useState(null);
  const requestKey = useRef(null);
  const selected = releases.find((row) => row.id === releaseId);
  const base = `/applications/${appId}`;

  useEffect(() => {
    if (workspaceFiles && Object.keys(workspaceFiles).length) {
      const source = Object.fromEntries(Object.entries(workspaceFiles).filter(([path]) =>
        !path.split("/").some((part) => part.startsWith(".env") || ["node_modules", ".git", ".next", ".venv", "venv", "__pycache__"].includes(part))
      ));
      setFiles(source);
      setSourceLabel("Current workspace source");
      setNotice("Workspace source selected. Environment files, dependencies and caches are excluded; add runtime secrets in Environment.");
      setName(workspaceName || "My application");
      requestKey.current = null;
    }
  }, [workspaceFiles, workspaceName]);
  useEffect(() => {
    if (requestedEnvironment) {
      setEnvironment(requestedEnvironment.name);
      setTab("Deployments");
      requestKey.current = null;
    }
  }, [requestedEnvironment]);
  useEffect(() => {
    onState?.({
      status: selected?.status || "idle",
      step: Math.max(0, stages.indexOf(selected?.status)),
      env: selected?.environment,
      logs,
      error: selected?.error || "",
      history: (app?.environments || []).flatMap((env) => {
        const row = releases.find((r) => r.id === env.active_id && r.status === "live");
        return row ? [{ id: row.id, env: env.name, url: env.url, commit: row.revision || row.id.slice(0, 8), when: date(row.created_at) }] : [];
      }),
    });
  }, [app, releases, selected, logs, onState]);

  const load = useCallback(async (signal) => {
    const [applications, provider] = await Promise.all([
      api("/applications", { signal }),
      api("/capabilities", { signal }),
    ]);
    setApps(applications);
    setCapabilities(provider);
    setAppId((current) => current || (embedded ? "" : applications[0]?.id) || "");
  }, [embedded]);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal)
      .catch((e) => {
        if (e.name !== "AbortError") setError(friendlyError(e));
      })
      .finally(() => setLoading(false));
    try {
      const draft = sessionStorage.getItem("aakaar:deployment-draft");
      if (draft) {
        const parsed = JSON.parse(draft);
        setFiles(parsed.files);
        setSourceLabel("Canvas HTML export");
        setName(parsed.name || "My application");
        sessionStorage.removeItem("aakaar:deployment-draft");
      }
    } catch {
      setError("Could not restore the source draft. Choose a source folder.");
    }
    return () => controller.abort();
  }, [load]);

  useEffect(() => {
    if (!appId) return;
    const controller = new AbortController();
    api(`/applications/${appId}/build-settings`, { signal: controller.signal }).then((value) => {
      if (!controller.signal.aborted) { setConfig(value); requestKey.current = null; }
    }).catch((e) => { if (e.name !== "AbortError") setError(friendlyError(e)); });
    return () => controller.abort();
  }, [appId]);

  useEffect(() => {
    if (!appId) return;
    const controller = new AbortController();
    let timer;
    setReleases([]);
    setApp(null);
    setReleaseId("");
    setDomains([]);
    setSecrets([]);
    const poll = async () => {
      try {
        const [application, history, domainRows, secretRows, provider, auditEntries] =
          await Promise.all([
            api(base, { signal: controller.signal }),
            api(`${base}/deployments`, { signal: controller.signal }),
            api(`${base}/domains`, { signal: controller.signal }),
            api(`${base}/secrets/${environment}`, {
              signal: controller.signal,
            }),
            api("/capabilities", { signal: controller.signal }),
            api(`${base}/audit`, { signal: controller.signal }),
          ]);
        setApp(application);
        setReleases(history);
        setDomains(domainRows);
        setAuditRows(auditEntries);
        setSecrets(secretRows);
        setCapabilities(provider);
        setReleaseId((current) =>
          history.some((r) => r.id === current)
            ? current
            : history[0]?.id || "",
        );
      } catch (e) {
        if (e.name !== "AbortError") setError(friendlyError(e));
      }
      if (!controller.signal.aborted) timer = setTimeout(poll, 4000);
    };
    poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [appId, base, environment]);

  useEffect(() => {
    setLogs([]);
    setRuntime(null);
    if (!releaseId) return;
    const controller = new AbortController();
    let timer;
    let cursor = 0;
    const poll = async () => {
      try {
        const [lines, sample] = await Promise.all([
          api(`${base}/deployments/${releaseId}/logs?after=${cursor}`, {
            signal: controller.signal,
          }),
          api(`${base}/deployments/${releaseId}/runtime`, {
            signal: controller.signal,
          }),
        ]);
        if (lines.length) {
          cursor = lines.at(-1).id;
          setLogs((old) => [...old, ...lines].slice(-1000));
        }
        setRuntime(sample);
      } catch (e) {
        if (e.name !== "AbortError") setError(friendlyError(e));
      }
      if (!controller.signal.aborted) timer = setTimeout(poll, 3000);
    };
    poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [base, releaseId]);

  async function action(work) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await work();
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  async function deploy() {
    if (!files || !appId) return;
    // Keep this key on transport failure so a retry cannot enqueue a duplicate release.
    requestKey.current ||= crypto.randomUUID();
    const row = await api(`${base}/deployments`, {
      method: "POST",
      key: requestKey.current,
      body: { environment, files, config },
    });
    requestKey.current = null;
    setReleases((old) => [row, ...old.filter((r) => r.id !== row.id)]);
    setReleaseId(row.id);
    setNotice(
      "Deployment queued. The worker will validate, build and verify this release.",
    );
  }

  async function releaseAction(kind, row) {
    const result = await api(`${base}/deployments/${row.id}/${kind}`, {
      method: "POST",
      key: crypto.randomUUID(),
      ...(kind === "promote" ? { body: { environment: "production" } } : {}),
    });
    if (result.id) {
      setReleases((old) => [result, ...old]);
      setReleaseId(result.id);
    }
    setNotice(
      kind === "cancel"
        ? "Cancellation requested."
        : "Release queued for verification.",
    );
  }

  function changeConfig(key, value) {
    requestKey.current = null;
    setConfig((old) => ({ ...old, [key]: value }));
  }
  const production = app?.environments?.find(
    (env) => env.name === "production",
  );

  return (
    <main className={`${s.shell} ${embedded ? s.embedded : ""}`}>
      {!embedded && <header className={s.header}>
        <Link href="/prompt-entry" className={s.brand}>
          Aakaar<span>IO</span>
          <small>DEPLOY</small>
        </Link>
        <nav>
          <Link href="/editor">Design</Link>
          <Link href="/code">Code</Link>
          <Link href="/code">IDE</Link>
          <Link href="/deployments" aria-current="page">Deploy</Link>
          <Link href="/settings">Settings</Link>
        </nav>
      </header>}
      <div className={s.heading}>
        <div>
          <p className={s.eyebrow}>AAKAAR CLOUD / DEPLOYER.IO</p>
          <h1>Build & deploy</h1>
          <p>Preview, staging, then production. Every release verified.</p>
        </div>
        <div className={s.provider}>
          <span
            className={capabilities?.worker_online ? s.online : s.offline}
          />
          {capabilities?.worker_online ? "Worker connected" : "Worker offline"}
          <small>Docker · blue-green releases</small>
        </div>
      </div>
      {error ? (
        <div role="alert" className={s.error}>
          {error}
          {error.includes("Sign in") ? (
            <>
              {" "}
              <Link href="/login">Sign in →</Link>
            </>
          ) : null}
          <button onClick={() => setError("")} aria-label="Dismiss error">
            ×
          </button>
        </div>
      ) : null}
      {notice ? (
        <p role="status" className={s.notice}>
          {notice}
        </p>
      ) : null}
      {capabilities && !capabilities.configured ? (
        <div className={s.setup}>
          <strong>Connect your deployment infrastructure</strong>
          <p>
            The provider has not been configured. Your applications and settings
            can be prepared now; deployment becomes available after a worker and
            HTTPS ingress are connected.
          </p>
        </div>
      ) : null}
      <div className={s.layout}>
        <aside className={s.sidebar}>
          <p className={s.label}>APPLICATIONS</p>
          {loading ? (
            <SkeletonList rows={3} label="Loading applications" />
          ) : apps.length ? (
            apps.map((item) => (
              <button
                key={item.id}
                className={item.id === appId ? s.chosen : ""}
                onClick={() => {
                  setAppId(item.id);
                  requestKey.current = null;
                }}
              >
                {item.name}
                <span>↗</span>
              </button>
            ))
          ) : (
            <p className={s.muted}>No applications yet. Name your first one below and press Create — it’s where releases, domains and secrets live.</p>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              action(async () => {
                const row = await api("/applications", {
                  method: "POST",
                  body: { name },
                });
                setApps((old) => [...old, row]);
                setAppId(row.id);
                setName("");
              });
            }}
          >
            <label htmlFor="app-name">New application</label>
            <input
              id="app-name"
              required
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Application name"
            />
            <button disabled={busy || loading} className={s.secondary}>
              + Create application
            </button>
          </form>
        </aside>
        <section className={s.content}>
          {!appId ? (
            <div className={s.empty}>
              <span>↗</span>
              <h2>A home for your application.</h2>
              <p>
                Create an application to deploy a source folder or the HTML
                preview exported from your canvas.
              </p>
            </div>
          ) : (
            <>
              <div className={s.summary}>
                <div>
                  <p className={s.label}>PRODUCTION</p>
                  <h2>{app?.name || "Loading…"}</h2>
                  {production?.active_id ? (
                    <a
                      href={production.url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {production.url?.replace("https://", "")} ↗
                    </a>
                  ) : (
                    <p>No production release yet</p>
                  )}
                </div>
                <div>
                  <p className={s.label}>LATEST RELEASE</p>
                  {releases[0] ? (
                    <>
                      <Status value={releases[0].status} />
                      <p>{date(releases[0].created_at)}</p>
                    </>
                  ) : (
                    <p>Ready for your first build</p>
                  )}
                </div>
                <div>
                  <p className={s.label}>ENVIRONMENT</p>
                  <select
                    aria-label="Environment"
                    value={environment}
                    onChange={(e) => {
                      setEnvironment(e.target.value);
                      requestKey.current = null;
                    }}
                  >
                    <option>preview</option>
                    <option>staging</option>
                    <option>production</option>
                  </select>
                  <p>Preview releases expire in 7 days</p>
                </div>
              </div>
              <nav className={s.tabs} aria-label="Deployment sections">
                {["Deployments", "Domains", "Environment", "Runtime", "Activity", "Capabilities"].map(
                  (name) => (
                    <button
                      key={name}
                      aria-current={tab === name ? "page" : undefined}
                      onClick={() => setTab(name)}
                    >
                      {name}
                    </button>
                  ),
                )}
              </nav>
              <div className={s.environmentCards}>
                {["preview", "staging", "production"].map((name) => {
                  const env = app?.environments?.find((item) => item.name === name);
                  return <article key={name} data-live={Boolean(env?.active_id)}>
                    <h3>{name}</h3>
                    <p>{name === "preview" ? "Every change gets its own link" : name === "staging" ? "Test before production" : "What your users see"}</p>
                    {env?.active_id && env.url ? <a href={env.url} target="_blank" rel="noopener noreferrer">{env.url.replace("https://", "")} ?</a> : <p>Not deployed</p>}
                    <button className={name === environment ? s.primary : ""} onClick={() => { setEnvironment(name); setTab("Deployments"); requestKey.current = null; }}>
                      {name === environment ? "Configuring " : "Configure "}{name}
                    </button>
                  </article>;
                })}
              </div>
              {tab === "Activity" && <section className={s.card}>
                <h2>Deployment activity</h2><p>Recorded actions for this application.</p>
                {auditRows.length ? <div className={s.tableWrap}><table><thead><tr><th>Time</th><th>Action</th><th>Target</th></tr></thead><tbody>{auditRows.map((row) => <tr key={row.id}><td>{date(row.created_at)}</td><td>{row.action.replaceAll("_", " ")}</td><td><code>{row.target}</code></td></tr>)}</tbody></table></div> : <p>No activity recorded.</p>}
              </section>}
              {tab === "Capabilities" && <section className={s.card}>
                <h2>Provider capabilities</h2><p>Availability reported by the deployment API. Infrastructure must be configured by your operator.</p>
                <div className={s.tableWrap}><table><thead><tr><th>Capability</th><th>Availability</th></tr></thead><tbody>{Object.entries(capabilities || {}).map(([key, value]) => <tr key={key}><td>{key.replaceAll("_", " ")}</td><td>{typeof value === "boolean" ? value ? "Available" : "Unavailable" : Array.isArray(value) ? value.join(", ") : String(value)}</td></tr>)}</tbody></table></div>
              </section>}
              {tab === "Deployments" ? (
                <>
                  <section className={s.card}>
                    <div className={s.cardTitle}>
                      <div>
                        <h2>Deploy a version</h2>
                        <p>
                          Choose source files. Dependencies are installed from
                          your lockfile.
                        </p>
                      </div>
                      <span className={s.number}>01 → 07</span>
                    </div>
                    <label className={s.upload}>
                      ↑ {sourceLabel || "Choose a source folder"}
                      <input
                        type="file"
                        webkitdirectory=""
                        directory=""
                        multiple
                        onChange={(e) => {
                          const list = e.target.files;
                          action(async () => {
                            const source = await readSourceFolder(list);
                            setFiles(source);
                            setSourceLabel(
                              `${Object.keys(source).length} source files selected`,
                            );
                            requestKey.current = null;
                          });
                        }}
                      />
                    </label>
                    {files ? (
                      <p className={s.muted}>
                        {Object.keys(files).length} files ·{" "}
                        {Math.ceil(JSON.stringify(files).length / 1024)} KB ·
                        source is validated before execution
                      </p>
                    ) : null}
                    <div className={s.formGrid}>
                      <label>
                        Framework
                        <select
                          value={config.framework}
                          onChange={(e) =>
                            changeConfig("framework", e.target.value)
                          }
                        >
                          {[
                            "auto",
                            "static",
                            "vite",
                            "next",
                            "node",
                            "python",
                          ].map((v) => (
                            <option key={v}>{v}</option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Health endpoint
                        <input
                          value={config.health_path}
                          onChange={(e) =>
                            changeConfig("health_path", e.target.value)
                          }
                          placeholder="/health"
                        />
                      </label>
                      <label>
                        Port
                        <input
                          type="number"
                          min={1024}
                          max={65535}
                          value={config.port}
                          onChange={(e) =>
                            changeConfig("port", Number(e.target.value))
                          }
                        />
                      </label>
                    </div>
                    <button disabled={busy || !files} onClick={() => action(async () => {
                      const result = await api(`${base}/analyze`, { method: "POST", body: { files, config, environment } });
                      setNotice(`${result.framework} detected in ${result.root_directory}. ${result.message}`);
                    })}>Validate source</button>{" "}
                    <button disabled={busy} onClick={() => action(async () => {
                      const result = await api(`${base}/build-settings`, { method: "PUT", body: config });
                      setConfig(result);
                      setNotice("Build settings saved for this application.");
                    })}>Save build settings</button>
                    <details>
                      <summary>Build and runtime settings</summary>
                      <div className={s.formGrid}>
                        {[
                          ["build_command", "Build command"],
                          ["test_command", "Test command"],
                          ["start_command", "Start command"],
                        ].map(([key, label]) => (
                          <label key={key}>
                            {label}
                            <input
                              value={config[key] || ""}
                              onChange={(e) =>
                                changeConfig(key, e.target.value || null)
                              }
                              placeholder="Framework default"
                            />
                          </label>
                        ))}
                      </div>
                      <RuntimeSettings
                        config={config}
                        changeConfig={changeConfig}
                      />
                      <p className={s.muted}>
                        Runtime: Node 22 or Python 3.13. Builds receive no
                        runtime secrets. Next.js uses a server runtime. Python
                        requires a start command and hashed requirements.
                      </p>
                    </details>
                    <div className={s.deployFooter}>
                      <p>
                        {environment === "production"
                          ? "Production traffic switches after verification."
                          : "Every release gets its own verified HTTPS URL."}
                      </p>
                      <button
                        className={s.primary}
                        disabled={busy || !files || !capabilities?.configured}
                        onClick={() =>
                          environment === "production"
                            ? setConfirmation({
                                text: "Deploy this source to production? Traffic switches only after health checks pass.",
                                run: deploy,
                              })
                            : action(deploy)
                        }
                      >
                        {busy ? "Working…" : `Deploy to ${environment} ↗`}
                      </button>
                    </div>
                  </section>
                  <div className={s.releaseGrid}>
                    <section className={s.card}>
                      <h2>Release history</h2>
                      {releases.length ? (
                        <div className={s.history}>
                          {releases.map((row) => (
                            <button
                              key={row.id}
                              aria-pressed={row.id === releaseId}
                              onClick={() => setReleaseId(row.id)}
                            >
                              <div>
                                <Status value={row.status} />
                                <code>{row.id.slice(0, 8)}</code>
                              </div>
                              <p>
                                {row.environment} ·{" "}
                                {row.framework || "detecting framework"}
                              </p>
                              <small>{date(row.created_at)}</small>
                            </button>
                          ))}
                        </div>
                      ) : (
                        <p className={s.muted}>
                          Your deployment history will appear here.
                        </p>
                      )}
                    </section>
                    <section className={`${s.card} ${s.logCard}`}>
                      <div className={s.cardTitle}>
                        <h2>Build & release log</h2>
                        {selected ? <Status value={selected.status} /> : null}
                      </div>
                      {selected ? (
                        <>
                          <div className={s.pipeline}>
                            {stages.map((stage, i) => (
                              <span
                                key={stage}
                                data-complete={
                                  stages.indexOf(selected.status) >= i
                                }
                                title={stage}
                              >{stage === "verifying" ? "Health check" : stage === "building" ? "Build & scan" : stage.replaceAll("_", " ")}</span>
                            ))}
                          </div>
                          <p className={s.muted}>
                            Source {selected.source_hash.slice(0, 12)} ·{" "}
                            {selected.framework || "pending"}
                          </p>
                          {selected.error ? (
                            <p className={s.failure}>
                              {selected.error_code}: {selected.error}
                            </p>
                          ) : null}
                          <pre aria-label="Deployment logs">
                            {logs.length
                              ? logs
                                  .map(
                                    (line) => `[${line.stage}] ${line.message}`,
                                  )
                                  .join("\n")
                              : "Waiting for the worker…"}
                          </pre>
                          <div className={s.actions}>
                            {["live", "retired"].includes(selected.status) &&
                            selected.environment !== "production" ? (
                              <button
                                disabled={busy}
                                onClick={() =>
                                  setConfirmation({
                                    text: "Promote this verified artifact to production using production runtime secrets?",
                                    run: () =>
                                      releaseAction("promote", selected),
                                  })
                                }
                              >
                                Promote to production
                              </button>
                            ) : null}
                            {selected.status === "live" ? (
                              <a
                                href={selected.url}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                Open release ↗
                              </a>
                            ) : null}
                            {!terminal.has(selected.status) &&
                            selected.status !== "activating" ? (
                              <button
                                disabled={busy}
                                onClick={() =>
                                  setConfirmation({
                                    text: "Cancel this deployment before activation?",
                                    run: () =>
                                      releaseAction("cancel", selected),
                                  })
                                }
                              >
                                Cancel
                              </button>
                            ) : null}
                            {terminal.has(selected.status) ? (
                              <button
                                disabled={busy}
                                onClick={() =>
                                  setConfirmation({
                                    text: "Rebuild and deploy this source again?",
                                    run: () => releaseAction("retry", selected),
                                  })
                                }
                              >
                                Redeploy
                              </button>
                            ) : null}
                            {["live", "retired"].includes(selected.status) &&
                            selected.environment !== "preview" ? (
                              <button
                                disabled={busy}
                                onClick={() =>
                                  setConfirmation({
                                    text: "Restore this application artifact? Current environment secrets are used; databases are unchanged.",
                                    run: () =>
                                      releaseAction("rollback", selected),
                                  })
                                }
                              >
                                Restore version
                              </button>
                            ) : null}
                          </div>
                        </>
                      ) : (
                        <p className={s.muted}>
                          Select a release to inspect its build and
                          verification.
                        </p>
                      )}
                    </section>
                  </div>
                </>
              ) : null}
              {tab === "Domains" ? (
                <><DNSPanel key={appId} appId={appId} domains={domains} encryption={capabilities?.runtime_secrets} action={action} confirm={setConfirmation} busy={busy} />
                <section className={s.card}>
                  <h2>Domains & certificates</h2>
                  <p>
                    Custom domains route to production after ownership and DNS
                    routing are verified.
                  </p>
                  <form
                    className={s.inlineForm}
                    onSubmit={(e) => {
                      e.preventDefault();
                      const form = e.currentTarget;
                      const hostname = new FormData(form).get("hostname");
                      action(async () => {
                        const row = await api(`${base}/domains`, {
                          method: "POST",
                          body: { hostname },
                        });
                        setDomains((old) => [...old, row]);
                        form.reset();
                      });
                    }}
                  >
                    <label>
                      Custom hostname
                      <input
                        name="hostname"
                        required
                        placeholder="app.example.com"
                      />
                    </label>
                    <button disabled={busy}>Add domain</button>
                  </form>
                  {domains.map((domain) => (
                    <article key={domain.id} className={s.domain}>
                      <div className={s.cardTitle}>
                        <h3>{domain.hostname}</h3>
                        <Status value={domain.status} />
                      </div>
                      <p>
                        TLS: {domain.certificate_status} · expires{" "}
                        {date(domain.certificate_expires_at)}
                      </p>
                      <p>{domain.diagnostic}</p>
                      <div className={s.tableWrap}>
                        <table>
                          <thead>
                            <tr>
                              <th>Type</th>
                              <th>Name</th>
                              <th>Value</th>
                            </tr>
                          </thead>
                          <tbody>
                            {domain.records.map((record) => (
                              <tr key={record.type}>
                                <td>{record.type}</td>
                                <td>
                                  <code>{record.name}</code>
                                </td>
                                <td>
                                  <code>{record.value}</code>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <button
                        disabled={busy}
                        onClick={() =>
                          action(async () => {
                            await api(`${base}/domains/${domain.id}/verify`, {
                              method: "POST",
                            });
                            setNotice("DNS verification queued.");
                          })
                        }
                      >
                        Verify DNS & TLS
                      </button>
                      <button disabled={busy || domain.status === "removing"} onClick={() => setConfirmation({
                        text: `Remove ${domain.hostname}? The worker will disconnect its HTTPS route. Your DNS records will remain unchanged.`,
                        run: async () => {
                          await api(`${base}/domains/${domain.id}`, { method: "DELETE" });
                          setDomains((rows) => rows.map((row) => row.id === domain.id ? { ...row, status: "removing" } : row));
                          setNotice("Domain removal queued.");
                        },
                      })}>Remove domain</button>
                    </article>
                  ))}
                </section></>
              ) : null}
              {tab === "Environment" ? (
                <section className={s.card}>
                  <h2>Runtime secrets · {environment}</h2>
                  <p>
                    Encrypted at rest. Values are never returned. Changes apply
                    to new deployments; redeploy to rotate running instances.
                  </p>
                  <form
                    className={s.inlineForm}
                    onSubmit={(e) => {
                      e.preventDefault();
                      const form = e.currentTarget;
                      const data = new FormData(form);
                      action(async () => {
                        await api(
                          `${base}/secrets/${environment}/${encodeURIComponent(data.get("name"))}`,
                          { method: "PUT", body: { value: data.get("value") } },
                        );
                        form.reset();
                        setSecrets(await api(`${base}/secrets/${environment}`));
                        setNotice("Secret saved for future releases.");
                      });
                    }}
                  >
                    <label>
                      Name
                      <input
                        name="name"
                        required
                        pattern="[A-Z_][A-Z0-9_]*"
                        placeholder="DATABASE_URL"
                      />
                    </label>
                    <label>
                      Value
                      <input
                        name="value"
                        type="password"
                        required
                        autoComplete="new-password"
                      />
                    </label>
                    <button disabled={busy || !capabilities?.runtime_secrets}>
                      Save secret
                    </button>
                  </form>
                  {!capabilities?.runtime_secrets ? (
                    <p className={s.failure}>
                      Secret encryption must be configured on the API and
                      worker.
                    </p>
                  ) : null}
                  {secrets.map((secret) => (
                    <div key={secret.name} className={s.secret}>
                      <code>{secret.name}</code>
                      <span>••••••••</span>
                      <button
                        disabled={busy}
                        onClick={() =>
                          setConfirmation({
                            text: `Remove ${secret.name} from future ${environment} releases? Existing instances retain their snapshot.`,
                            run: async () => {
                              await api(
                                `${base}/secrets/${environment}/${secret.name}`,
                                { method: "DELETE" },
                              );
                              setSecrets((old) =>
                                old.filter((r) => r.name !== secret.name),
                              );
                            },
                          })
                        }
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </section>
              ) : null}
              {tab === "Runtime" ? (
                <section className={s.card}>
                  <h2>Runtime observations</h2>
                  <p>
                    Selected release: {selected?.id.slice(0, 8) || "none"} ·
                    Checked {date(runtime?.checked_at)}
                  </p>
                  <Status value={runtime?.health} />
                  <p className={s.muted}>
                    Observations update about once a minute. No data means the
                    worker has not collected a sample.
                  </p>
                  <pre>
                    {runtime?.sample
                      ? JSON.stringify(runtime.sample.metrics, null, 2)
                      : "No runtime metrics available."}
                  </pre>
                  <h3>Recent application output</h3>
                  <pre>
                    {runtime?.sample?.logs || "No runtime logs available."}
                  </pre>
                </section>
              ) : null}
            </>
          )}
        </section>
        {!embedded && <aside className={s.inspector}>
          <h3>Deployment context</h3>
          <p>Live state from your deployment engine.</p>
          <div className={s.contextBlock}><small>APPLICATION</small><strong>{app?.name || "Select an application"}</strong><small>ENVIRONMENT</small><strong>{environment}</strong><small>SOURCE</small><strong>{sourceLabel || "No source selected"}</strong></div>
          <div className={s.contextBlock}><small>RELEASE</small><Status value={selected?.status || "idle"} /><p>{selected?.error || "Build output and health checks appear after a release is queued."}</p></div>
          <button onClick={() => setTab("Runtime")} disabled={!appId}>Inspect runtime</button>
          <button onClick={() => setTab("Activity")} disabled={!appId}>View activity</button>
        </aside>}
      </div>
      {confirmation ? (
        <Confirmation
          confirmation={confirmation}
          close={() => setConfirmation(null)}
          perform={action}
        />
      ) : null}
    </main>
  );
}
