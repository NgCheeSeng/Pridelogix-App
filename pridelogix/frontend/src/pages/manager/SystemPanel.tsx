import { useQuery } from "@tanstack/react-query";
import { Cpu, Database, Download, FileSpreadsheet, Power, RefreshCw, Upload } from "lucide-react";
import type { ChangeEvent } from "react";
import { api } from "../../lib/api";
import { useManagerAction, type Notify } from "./useManagerAction";

export function SystemPanel({ notify }: { notify: Notify }) {
  const status = useQuery({ queryKey: ["system-status"], queryFn: api.getSystemStatus });
  const sys = status.data;
  const { mutate: run, isPending } = useManagerAction(notify);

  const handleBackup = () => run(async () => {
    const backup = await api.createBackup();
    return { text: `Local backup saved to ${backup.backup_path} (SHA-256 ${backup.sha256.slice(0, 12)}…)` };
  });

  const handleRefreshForecast = () => run(async () => {
    const res = await api.refreshForecast();
    const count = res.published.length;
    return {
      warning: count === 0,
      text: count > 0
        ? `Published ${count} monthly forecast issue(s) for PPO+ staffing predictions.`
        : "No prior monthly operations history found yet. Import an operations log first.",
      change: "forecast-refresh",
    };
  });

  function handleUploadHistory(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    run(async () => {
      const result = await api.uploadHistoryFile(file);
      const fcCount = result.forecasts_published?.length ?? 0;
      const inb = result.result?.summary?.counts?.inbound_requests;
      const detail = [
        inb !== undefined ? `${inb} inbound record(s)` : null,
        fcCount > 0 ? `${fcCount} monthly forecast(s) published for PPO+` : null,
      ].filter(Boolean).join(" · ");
      return {
        text: `Operations log ${result.status} from ${file.name}${detail ? ` (${detail})` : ""}.`,
        change: "history-import",
      };
    });
  }

  function handleShutdown() {
    if (!window.confirm("Shut down the local PrideLogix application now?")) return;
    run(async () => {
      await api.shutdownApp();
      return { warning: true, text: "PrideLogix is shutting down. You may close this tab." };
    });
  }

  return (
    <section className="panel" aria-labelledby="system-title">
      <div className="panel-header">
        <div>
          <h2 id="system-title">
            <Cpu size={16} style={{ marginRight: 6, verticalAlign: -2 }} aria-hidden="true" />
            Operations log importer, database &amp; model status
          </h2>
          <p>
            Import PrideLogix warehouse operations logs (<code>.sqlite</code>) to activate PPO+
            advance predictions, download the blank log template, or manage local backups inside
            the system folder.
          </p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <label className="btn sm primary" style={{ cursor: "pointer" }}>
            <Upload size={14} aria-hidden="true" />
            Import operations log (.sqlite)
            <input
              type="file"
              accept=".sqlite,.db"
              disabled={isPending}
              onChange={handleUploadHistory}
              style={{ display: "none" }}
            />
          </label>
          <a
            className="btn sm"
            href="/api/v1/system/template"
            download="PrideLogix-operations-log-template.sqlite"
          >
            <FileSpreadsheet size={14} aria-hidden="true" />
            Blank log template
          </a>
          <button type="button" className="btn sm" disabled={isPending} onClick={() => void handleRefreshForecast()}>
            <RefreshCw size={14} aria-hidden="true" />
            Refresh PPO+ forecast
          </button>
          <button type="button" className="btn sm" disabled={isPending} onClick={() => void handleBackup()}>
            <Download size={14} aria-hidden="true" />
            Create backup
          </button>
          {sys?.can_shutdown && (
            <button type="button" className="btn sm danger" onClick={() => void handleShutdown()}>
              <Power size={14} aria-hidden="true" />
              Exit PrideLogix
            </button>
          )}
        </div>
      </div>

      {status.isPending && (
        <p role="status">Checking the local database, staffing model and solver…</p>
      )}
      {status.isError && (
        <div className="banner err" role="alert">
          <span>Could not verify system status. {status.error.message}</span>
          <button type="button" className="btn sm" onClick={() => void status.refetch()}>Retry</button>
        </div>
      )}
      {sys && (
        <>
          <div className="summary-strip">
            <div className="stat-cell">
              <span className="label">Staffing policy</span>
              <span className="val">{sys.policy.active}</span>
              <span className="sub tabular">
                {sys.policy.status === "verified"
                  ? `Verified SHA ${sys.policy.checkpoint_sha256?.slice(0, 12)}…`
                  : sys.policy.label}
              </span>
            </div>
            <div className="stat-cell">
              <span className="label">Crew solver</span>
              <span className="val">{sys.solver.name}</span>
              <span className="sub">Status: {sys.solver.status}</span>
            </div>
            <div className="stat-cell">
              <span className="label">Database location</span>
              <span className="val" style={{ fontSize: "0.82rem", wordBreak: "break-all" }}>
                <Database size={13} style={{ marginRight: 4 }} aria-hidden="true" />
                {sys.db_path}
              </span>
              <span className="sub">{sys.packaged ? "Packaged Windows app" : "System folder database"}</span>
            </div>
            <div className="stat-cell">
              <span className="label">Monthly forecast</span>
              <span className="val tabular">{sys.forecast.target_month}</span>
              <span className="sub">
                {sys.forecast.status === "available"
                  ? `Active (${sys.forecast.model ?? "formal issue"})`
                  : "Awaiting operations log import"}
              </span>
            </div>
          </div>

          {sys.imports.length > 0 && (
            <div className="table-wrap" style={{ marginTop: 14 }}>
              <table className="data-table tabular">
                <thead>
                  <tr>
                    <th>Imported log</th>
                    <th>Dataset ID</th>
                    <th>Coverage</th>
                    <th>Inbound records</th>
                    <th>SHA-256</th>
                    <th>Imported at (UTC)</th>
                  </tr>
                </thead>
                <tbody>
                  {sys.imports.map((imp) => (
                    <tr key={`${imp.dataset_id}-${imp.content_digest}`}>
                      <td><strong>{imp.source_name}</strong></td>
                      <td>{imp.dataset_id}</td>
                      <td>
                        {imp.summary?.coverage?.first_month
                          ? `${imp.summary.coverage.first_month} → ${imp.summary.coverage.last_month}`
                          : "—"}
                      </td>
                      <td>{imp.summary?.counts?.inbound_requests ?? "—"}</td>
                      <td>{imp.content_digest.slice(0, 12)}…</td>
                      <td>{imp.imported_at.slice(0, 19).replace("T", " ")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
