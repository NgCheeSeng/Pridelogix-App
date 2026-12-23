import { useQuery } from "@tanstack/react-query";
import {
  CalendarCheck2,
  Cpu,
  Database,
  Download,
  FileSpreadsheet,
  FolderArchive,
  HardDrive,
  Power,
  RefreshCw,
  ShieldCheck,
  Upload,
} from "lucide-react";
import { useState, type ChangeEvent, type DragEvent } from "react";
import { EmptyState, ErrorState, Kpi, LoadingBlock, NoticeBanner, OfflineBanner, PageHeader } from "../components/ui";
import { api } from "../lib/api";
import { formatMonth, mytDateTime, plural } from "../lib/format";
import type { RuntimeChangesResponse } from "../lib/schemas";
import { useManagerAction, type Notice } from "./manager/useManagerAction";

interface SettingsPageProps {
  changes?: RuntimeChangesResponse;
  backendOffline: boolean;
}

export function SettingsPage({ changes, backendOffline }: SettingsPageProps) {
  const [notice, setNotice] = useState<Notice | null>(null);
  const [dragging, setDragging] = useState(false);

  const statusQuery = useQuery({
    queryKey: ["system-status"],
    queryFn: api.getSystemStatus,
  });
  const sys = statusQuery.data;
  const { mutate: run, isPending } = useManagerAction(setNotice);

  const processFile = (file: File) => {
    run(async () => {
      const result = await api.uploadHistoryFile(file);
      const fcCount = result.forecasts_published?.length ?? 0;
      const inb = result.result?.summary?.counts?.inbound_requests;
      const detail = [
        inb !== undefined ? plural(inb, "inbound record") : null,
        fcCount > 0 ? `${plural(fcCount, "monthly forecast")} published for PPO+` : null,
      ]
        .filter(Boolean)
        .join(" · ");
      return {
        change: "history-import",
        text: `Operations log ${result.status} from ${file.name}${detail ? ` (${detail})` : ""}.`,
      };
    });
  };

  const handleUploadChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    processFile(file);
  };

  const handleDrop = (e: DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    setDragging(false);
    if (isPending || backendOffline) return;
    const file = e.dataTransfer.files?.[0];
    if (file) processFile(file);
  };

  const handleRefreshForecast = () =>
    run(async () => {
      const res = await api.refreshForecast();
      const count = res.published.length;
      return {
        warning: count === 0,
        change: "forecast-refresh",
        text:
          count > 0
            ? `Published ${plural(count, "monthly forecast issue")} for PPO+ advance staffing predictions.`
            : "No prior monthly operations history found yet. Import an operations log (.sqlite) first.",
      };
    });

  const handleBackup = () =>
    run(async () => {
      const backup = await api.createBackup();
      return {
        text: `Local SQLite backup saved to ${backup.backup_path} (SHA-256 ${backup.sha256.slice(0, 12)}…).`,
      };
    });

  const handleShutdown = () => {
    if (!window.confirm("Shut down the local PrideLogix application now?")) return;
    run(async () => {
      await api.shutdownApp();
      return { warning: true, text: "PrideLogix is shutting down. You may close this browser tab." };
    });
  };

  return (
    <main className="page-main">
      <PageHeader
        title="Operations settings"
        description="Import validated PrideLogix warehouse operations logs (.sqlite), download the blank exchange template, manage local SQLite backups, and verify PPO+ / CP-SAT runtime health."
        aside={
          <span className="sync-badge tabular" title="Local change version (live across tabs)">
            <span className={`sync-dot${backendOffline ? " off" : ""}`} aria-hidden="true" />
            Sync v{changes?.change_version ?? sys?.runtime.change_version ?? 0}
          </span>
        }
      />

      <OfflineBanner show={backendOffline} />
      <NoticeBanner notice={notice} onDismiss={() => setNotice(null)} />

      {/* 1. Operations Log Importer & Database Controls */}
      <section className="panel" aria-labelledby="importer-title">
        <div className="panel-header">
          <div>
            <h2 id="importer-title">
              <Upload size={16} aria-hidden="true" className="h-icon" />
              Operations log importer &amp; database controls
            </h2>
            <p>
              Uploaded logs are validated against the PrideLogix schema contract, archived under{" "}
              <code>database/imports/</code>, and automatically publish causal monthly forecasts for PPO+.
            </p>
          </div>
        </div>

        <label
          className={`dropzone${dragging ? " dragging" : ""}${isPending || backendOffline ? " disabled" : ""}`}
          onDragOver={(e) => {
            e.preventDefault();
            if (!isPending && !backendOffline) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
        >
          <span className="dropzone-icon" aria-hidden="true">
            <Upload size={22} />
          </span>
          <span className="dropzone-copy">
            <strong>{isPending ? "Validating & importing operations log…" : "Import operations log (.sqlite)"}</strong>
            <span>Drop a PrideLogix SQLite history file here, or click to browse this PC.</span>
          </span>
          <span className="btn primary sm">Choose .sqlite file</span>
          <input
            type="file"
            accept=".sqlite,.db"
            disabled={isPending || backendOffline}
            onChange={handleUploadChange}
            className="sr-only"
          />
        </label>

        <div className="settings-actions">
          <a
            className="btn"
            href="/api/v1/system/template"
            download="PrideLogix-operations-log-template.sqlite"
          >
            <FileSpreadsheet size={15} aria-hidden="true" />
            Download blank template (.sqlite)
          </a>
          <button
            type="button"
            className="btn"
            disabled={isPending || backendOffline}
            onClick={handleRefreshForecast}
          >
            <RefreshCw size={15} aria-hidden="true" className={isPending ? "spin" : undefined} />
            Refresh PPO+ forecast
          </button>
          <button
            type="button"
            className="btn"
            disabled={isPending || backendOffline}
            onClick={handleBackup}
          >
            <Download size={15} aria-hidden="true" />
            Create local backup
          </button>
          {sys?.can_shutdown && (
            <button
              type="button"
              className="btn danger"
              disabled={isPending}
              onClick={handleShutdown}
            >
              <Power size={15} aria-hidden="true" />
              Exit PrideLogix
            </button>
          )}
        </div>
      </section>

      {/* 2. Model, Solver & Database Health Strip */}
      <section className="panel" aria-labelledby="health-title">
        <div className="panel-header compact">
          <div>
            <h2 id="health-title">
              <Cpu size={16} aria-hidden="true" className="h-icon" />
              Model, solver &amp; database health
            </h2>
            <p>Live local verification of the transferred PPO+ checkpoint, OR-Tools CP-SAT solver, and SQLite store.</p>
          </div>
        </div>

        {statusQuery.isPending ? (
          <LoadingBlock rows={2} height={58} label="Checking local database, staffing model, and solver…" />
        ) : statusQuery.isError || !sys ? (
          <ErrorState
            title="Could not verify system status."
            error={statusQuery.error}
            onRetry={() => void statusQuery.refetch()}
          />
        ) : (
          <div className="kpi-strip">
            <Kpi
              icon={ShieldCheck}
              label="Staffing Policy"
              value={sys.policy.active}
              sub={
                sys.policy.status === "verified"
                  ? `Verified SHA ${sys.policy.checkpoint_sha256?.slice(0, 12) ?? "—"}…`
                  : sys.policy.label
              }
              tone={sys.policy.status === "verified" ? "ok" : "warn"}
            />
            <Kpi
              icon={Cpu}
              label="Crew Solver"
              value={sys.solver.name}
              sub={`Status: ${sys.solver.status}`}
              tone={sys.solver.status === "ready" ? "ok" : "warn"}
            />
            <Kpi
              icon={Database}
              label="Active Database"
              value={<span className="db-path-val">{sys.db_path}</span>}
              sub={sys.packaged ? "Packaged Windows desktop app" : "Local system folder database"}
            />
            <Kpi
              icon={CalendarCheck2}
              label="Monthly Forecast"
              value={formatMonth(sys.forecast.target_month)}
              sub={
                sys.forecast.status === "available"
                  ? `Active (${sys.forecast.model ?? "causal issue"})`
                  : "Awaiting operations log import"
              }
              tone={sys.forecast.status === "available" ? "info" : "warn"}
            />
          </div>
        )}
      </section>

      {/* 3. Imported Operations Logs Ledger */}
      <section className="panel" aria-labelledby="imports-title">
        <div className="panel-header compact">
          <div>
            <h2 id="imports-title">
              <FolderArchive size={16} aria-hidden="true" className="h-icon" />
              Imported operations logs
            </h2>
            <p>Audit trail of validated SQLite history imports recorded in this database.</p>
          </div>
          {sys && (
            <span className="badge neutral tabular">{plural(sys.imports.length, "import")}</span>
          )}
        </div>

        {statusQuery.isPending ? (
          <LoadingBlock rows={2} height={38} />
        ) : !sys || sys.imports.length === 0 ? (
          <EmptyState icon={HardDrive} title="No operations logs imported yet.">
            Import a validated <code>.sqlite</code> warehouse log above to populate 24-month demand history,
            activate PPO+ staffing predictions, and populate the Client Analysis directory.
          </EmptyState>
        ) : (
          <div className="table-wrap">
            <table className="data-table dense tabular">
              <thead>
                <tr>
                  <th>Source file</th>
                  <th>Dataset ID</th>
                  <th>Month coverage</th>
                  <th className="num">Inbound records</th>
                  <th className="num">Flagged outbound</th>
                  <th>SHA-256</th>
                  <th>Imported · MYT</th>
                </tr>
              </thead>
              <tbody>
                {sys.imports.map((imp) => {
                  const cov = imp.summary?.coverage;
                  const monthCount = Array.isArray(cov?.months_covered)
                    ? cov.months_covered.length
                    : typeof cov?.months_covered === "number"
                    ? cov.months_covered
                    : null;
                  const outboundCount = imp.summary?.flagged_outbound_ids?.length ?? 0;
                  return (
                    <tr key={`${imp.dataset_id}-${imp.content_digest}`}>
                      <td>
                        <strong>{imp.source_name}</strong>
                      </td>
                      <td>
                        <span className="mono-tag">{imp.dataset_id}</span>
                      </td>
                      <td className="nowrap">
                        {cov?.first_month
                          ? `${cov.first_month} → ${cov.last_month}${monthCount ? ` (${monthCount}m)` : ""}`
                          : "—"}
                      </td>
                      <td className="num">
                        <strong>{imp.summary?.counts?.inbound_requests ?? "—"}</strong>
                      </td>
                      <td className="num">
                        {outboundCount > 0 ? (
                          <span className="badge warn">{outboundCount} excluded</span>
                        ) : (
                          <span className="text-muted">0</span>
                        )}
                      </td>
                      <td>
                        <span className="mono-tag">{imp.content_digest.slice(0, 12)}…</span>
                      </td>
                      <td className="nowrap">{mytDateTime(imp.imported_at)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
