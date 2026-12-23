import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Calendar, CheckCircle2, ChevronLeft, ChevronRight, RefreshCw, TrendingUp, Users } from "lucide-react";
import { useState } from "react";
import { api } from "../lib/api";
import type { RuntimeChangesResponse } from "../lib/schemas";
import { CustomerMatches } from "./manager/CustomerMatches";
import { OutlookPanel } from "./manager/OutlookPanel";
import { RosterPanel } from "./manager/RosterPanel";
import { ShiftPanel } from "./manager/ShiftPanel";
import { SystemPanel } from "./manager/SystemPanel";
import { useManagerAction, type Notice } from "./manager/useManagerAction";

function addDays(isoDay: string, delta: number): string {
  const [y, m, d] = isoDay.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
}

interface ManagerPageProps {
  changes?: RuntimeChangesResponse;
  backendOffline: boolean;
}

type ManagerTab = "shift" | "roster" | "planning";

export function ManagerPage({ changes, backendOffline }: ManagerPageProps) {
  const [tab, setTab] = useState<ManagerTab>("shift");
  const [notice, setNotice] = useState<Notice | null>(null);
  const [chosenDay, setDay] = useState<string | null>(null);
  const selectedDay = chosenDay ?? changes?.business_day ?? "";
  const { mutate: run } = useManagerAction(setNotice);
  const shiftQuery = useQuery({
    queryKey: ["shift", selectedDay],
    queryFn: () => api.getShift(selectedDay),
    enabled: !!selectedDay && tab !== "planning",
  });
  const decision = shiftQuery.data?.staffing_decisions.at(-1);
  const refresh = () => run(async () => {
    await api.refreshClock();
    return { change: "manual-clock-refresh" };
  });

  return (
    <main className="page-main">
      <div className="page-header">
        <div>
          <h1>Inbound operations workspace</h1>
          <p>
            Manage daily inbound work, automatic PPO+ &amp; CP-SAT crew plans, roster limits, and
            rolling 7-day / monthly demand forecasts on one local database.
          </p>
        </div>

        <div className="tab-bar" role="tablist" aria-label="Manager sections">
          <button
            type="button"
            role="tab"
            className="tab-btn"
            aria-selected={tab === "shift"}
            onClick={() => setTab("shift")}
          >
            <Calendar size={15} aria-hidden="true" />
            Shift work
          </button>
          <button
            type="button"
            role="tab"
            className="tab-btn"
            aria-selected={tab === "roster"}
            onClick={() => setTab("roster")}
          >
            <Users size={15} aria-hidden="true" />
            Edit roster &amp; staffing
          </button>
          <button
            type="button"
            role="tab"
            className="tab-btn"
            aria-selected={tab === "planning"}
            onClick={() => setTab("planning")}
          >
            <TrendingUp size={15} aria-hidden="true" />
            Advance planning &amp; system
          </button>
        </div>
      </div>

      {backendOffline && (
        <div className="banner err" role="alert">
          <AlertTriangle size={18} aria-hidden="true" />
          <div>
            <strong>Local backend unreachable.</strong> Start PrideLogix locally to resume updates
            (no internet connection required).
          </div>
        </div>
      )}

      {changes?.history_coverage_ended && (
        <div className="banner warn" role="status">
          <AlertTriangle size={18} aria-hidden="true" />
          <div>
            <strong>Synthetic history coverage ended ({changes.history_coverage?.last_month}):</strong>{" "}
            continuing on live Malaysia clock and local operations without wrapping history.
          </div>
        </div>
      )}

      {notice && (
        <div className={`banner ${notice.kind}`} role="status">
          {notice.kind === "ok" ? (
            <CheckCircle2 size={18} aria-hidden="true" />
          ) : (
            <AlertTriangle size={18} aria-hidden="true" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {/* Date navigator shared by Shift work and Edit roster (strictly side-effect free) */}
      {tab !== "planning" && selectedDay && (
        <section className="panel" style={{ marginBottom: 16 }}>
          <div className="panel-header" style={{ marginBottom: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn sm"
                aria-label="Previous day"
                onClick={() => setDay(addDays(selectedDay, -1))}
              >
                <ChevronLeft size={15} aria-hidden="true" />
                Prev day
              </button>
              <input
                type="date"
                aria-label="Select service date"
                className="tabular"
                value={selectedDay}
                onChange={(e) => e.target.value && setDay(e.target.value)}
                style={{ minHeight: 34, padding: "0 8px" }}
              />
              <button
                type="button"
                className="btn sm"
                aria-label="Next day"
                onClick={() => setDay(addDays(selectedDay, 1))}
              >
                Next day
                <ChevronRight size={15} aria-hidden="true" />
              </button>
              {changes?.business_day && selectedDay !== changes.business_day && (
                <button
                  type="button"
                  className="btn sm subtle"
                  onClick={() => setDay(null)}
                >
                  Today ({changes.business_day})
                </button>
              )}
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span className="badge info tabular">
                {decision ? `Policy applied · ${decision.policy}` : "Staffing decision pending"}
              </span>
              <span className="badge neutral tabular">
                Sync v{changes?.change_version ?? shiftQuery.data?.change_version ?? 0}
              </span>
              <button
                type="button"
                className="btn sm"
                onClick={refresh}
              >
                <RefreshCw size={14} aria-hidden="true" />
                Check due updates
              </button>
            </div>
          </div>
        </section>
      )}

      {tab === "shift" && (
        <ShiftPanel key={selectedDay} selectedDay={selectedDay} shiftQuery={shiftQuery} notify={setNotice} />
      )}
      {tab === "roster" && selectedDay && (
        <RosterPanel selectedDay={selectedDay} shift={shiftQuery.data} notify={setNotice} />
      )}
      {tab === "planning" && (
        <>
          <OutlookPanel />
          <CustomerMatches notify={setNotice} />
          <SystemPanel notify={setNotice} />
        </>
      )}
    </main>
  );
}
