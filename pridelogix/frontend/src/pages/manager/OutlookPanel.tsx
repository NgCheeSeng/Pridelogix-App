import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Sparkles } from "lucide-react";
import { api } from "../../lib/api";

export function OutlookPanel() {
  const outlookQuery = useQuery({ queryKey: ["outlook"], queryFn: api.getOutlook });
  const data = outlookQuery.data;
  const pol = data?.policy_prediction_summary;

  return (
    <>
      <section className="panel" aria-labelledby="seven-day-title">
        <div className="panel-header">
          <div>
            <h2 id="seven-day-title">Next seven days · PPO+ staffing &amp; workload predictions</h2>
            <p>
              {data
                ? `Rolling window ${data.next_seven_days.window_start} to ${data.next_seven_days.window_end} (${data.next_seven_days.history_months} month(s) of operations history).`
                : "Loading rolling 7-day outlook and policy predictions…"}
            </p>
          </div>
          {pol && (
            <span className={`badge ${pol.policy_active ? "ok" : "info"}`}>
              <Sparkles size={13} aria-hidden="true" />
              {pol.policy_active ? "PPO+ policy active" : "Awaiting operations log"}
            </span>
          )}
        </div>

        {pol && !pol.has_operations_log && (
          <div className="banner info" style={{ marginBottom: 14 }}>
            <AlertTriangle size={16} aria-hidden="true" />
            <span>
              <strong>Plain database ready:</strong> Import a PrideLogix warehouse operations log
              (<code>.sqlite</code>) in the system panel below—or download the blank template—to
              activate PPO+ advance staffing predictions and monthly customer demand forecasts.
            </span>
          </div>
        )}

        {outlookQuery.isPending ? (
          <div className="skeleton" style={{ height: 120 }} />
        ) : outlookQuery.isError || !data ? (
          <div className="banner err">
            {outlookQuery.isError ? outlookQuery.error.message : "Outlook unavailable."}
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data-table tabular">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Confirmed</th>
                  <th>Expected add.</th>
                  <th>Backlog</th>
                  <th>Workload (h)</th>
                  <th>Roster</th>
                  <th>PPO+ Plan</th>
                  <th>CP-SAT Min</th>
                  <th>Gap / Conflict</th>
                  <th>Peak reason</th>
                </tr>
              </thead>
              <tbody>
                {data.next_seven_days.days.map((d) => (
                  <tr key={d.day}>
                    <td>
                      <strong>{d.day}</strong> ({d.weekday})
                    </td>
                    <td>{d.closed ? "—" : d.confirmed_bookings}</td>
                    <td>{d.closed ? "—" : d.expected_additions.toFixed(1)}</td>
                    <td>{d.closed ? "—" : d.carried_backlog_orders}</td>
                    <td>{d.closed ? "—" : d.expected_workload_hours.toFixed(1)}</td>
                    <td>{d.closed ? "Closed" : d.roster_cap}</td>
                    <td>
                      {d.closed ? (
                        "—"
                      ) : (
                        <>
                          <strong>{d.ppo_applied_workers ?? d.workers_needed}</strong>{" "}
                          <span className={`badge ${d.policy_source === "PPO+" ? "ok" : "neutral"}`}>
                            {d.policy_source ?? "booking-only"}
                          </span>
                          {(d.ppo_reserve_if_1_absent ?? 0) > 0 && (
                            <div className="field-hint">
                              +{d.ppo_reserve_if_1_absent} res if 1 absent
                            </div>
                          )}
                        </>
                      )}
                    </td>
                    <td>{d.closed ? "0" : d.workers_needed}</td>
                    <td>
                      {d.closed ? (
                        <span className="badge neutral">Closed</span>
                      ) : d.bay_conflict ? (
                        <span className="badge err">Bay conflict</span>
                      ) : d.shortfall > 0 ? (
                        <span className="badge warn">+{d.shortfall} needed</span>
                      ) : (
                        <span className="badge ok">Covered</span>
                      )}
                    </td>
                    <td>{d.peak_reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {data && (
        <section className="panel" aria-labelledby="month-title">
          <div className="panel-header">
            <div>
              <h2 id="month-title">
                Next month summary — {data.next_month.target_month}
              </h2>
              <p>
                Warehouse totals and recurring customer patterns from{" "}
                {data.next_month.history_months} month(s) of imported operations history.
              </p>
            </div>
            <span className="badge info">
              Regime: {data.next_month.warehouse.regime}
            </span>
          </div>

          <div className="summary-strip">
            <div className="stat-cell">
              <span className="label">Expected containers</span>
              <span className="val tabular">
                {data.next_month.warehouse.expected_containers.toFixed(1)}
              </span>
            </div>
            <div className="stat-cell">
              <span className="label">Expected lorries</span>
              <span className="val tabular">
                {data.next_month.warehouse.expected_lorries.toFixed(1)}
              </span>
            </div>
            <div className="stat-cell">
              <span className="label">Workload range (P10 / P50 / P90)</span>
              <span className="val tabular">
                {data.next_month.warehouse.p10_hours.toFixed(0)} /{" "}
                {data.next_month.warehouse.p50_hours.toFixed(0)} /{" "}
                {data.next_month.warehouse.p90_hours.toFixed(0)} h
              </span>
              <span className="sub">
                Pressure: {data.next_month.warehouse.staffing_pressure}
              </span>
            </div>
            <div className="stat-cell">
              <span className="label">Est. cartons / pallets</span>
              <span className="val tabular">
                {Math.round(data.next_month.warehouse.expected_cartons).toLocaleString()} ctn ·{" "}
                {Math.round(data.next_month.warehouse.expected_pallets).toLocaleString()} plt
              </span>
            </div>
          </div>

          {data.next_month.customers.length > 0 && (
            <div className="table-wrap">
              <table className="data-table tabular">
                <thead>
                  <tr>
                    <th>Customer</th>
                    <th>Est. containers</th>
                    <th>Est. lorries</th>
                    <th>Stated vs observed window</th>
                    <th>History coverage</th>
                  </tr>
                </thead>
                <tbody>
                  {data.next_month.customers.slice(0, 12).map((c) => (
                    <tr key={c.customer_id}>
                      <td>
                        <strong>{c.display_name}</strong> ({c.customer_id})
                      </td>
                      <td>{c.expected_containers.toFixed(1)}</td>
                      <td>{c.expected_lorries.toFixed(1)}</td>
                      <td>
                        {c.stated_preference.arrival_preference} / {c.observed_pattern.dominant_arrival_window}
                      </td>
                      <td>
                        {c.cold_start ? "New / limited" : `${c.history_months}m (${c.delivery_likelihood})`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </>
  );
}
