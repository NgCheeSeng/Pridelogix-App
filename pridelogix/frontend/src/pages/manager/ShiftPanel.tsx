import type { UseQueryResult } from "@tanstack/react-query";
import { AlertTriangle, ShieldAlert } from "lucide-react";
import { useState } from "react";
import { api, makeIdempotencyKey } from "../../lib/api";
import type { ShiftOrder, ShiftWorkResponse } from "../../lib/schemas";
import { OrderDialog, type Dialog } from "./OrderDialog";
import { useManagerAction, type Notify } from "./useManagerAction";

const warehouseTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Kuala_Lumpur", hour: "2-digit", minute: "2-digit",
});
const myt = (stamp: string) => warehouseTime.format(new Date(stamp));

type Props = {
  selectedDay: string;
  shiftQuery: UseQueryResult<ShiftWorkResponse>;
  notify: Notify;
};

export function ShiftPanel({ selectedDay, shiftQuery, notify }: Props) {
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const { mutate: run, isPending } = useManagerAction(notify);
  const shift = shiftQuery.data;
  const latestDecision = shift?.staffing_decisions.at(-1);

  function handleArrived(order: ShiftOrder) {
    if (!shift) return;
    run(async () => {
      await api.recordArrival(order.booking_id, shift.revision, makeIdempotencyKey("arr"));
      return { change: "arrival", text: `Recorded gate arrival for ${order.reference}.` };
    });
  }

  function openRescheduleModal(order: ShiftOrder) {
    run(async () => {
      const { source_revision, alternatives } = await api.getRescheduleOptions(order.booking_id);
      setDialog({ type: "reschedule", order, revision: source_revision, alternatives });
      return {};
    });
  }

  return (
    <>
      <section className="panel" aria-labelledby="shift-title">
        <div className="panel-header">
          <div>
            <h2 id="shift-title">Shift work — {selectedDay}</h2>
            <p>
              Single inbound list with live stage status and four permitted manager actions
              (Arrived, Completed, Reschedule, Cancelled).
            </p>
          </div>
          {shift && shift.at_risk_count > 0 && (
            <span className="badge err">
              <ShieldAlert size={13} aria-hidden="true" />
              {shift.at_risk_count} order(s) at risk
            </span>
          )}
        </div>

        {shiftQuery.isPending ? (
          <div style={{ display: "grid", gap: 10 }}>
            <div className="skeleton" style={{ height: 52 }} />
            <div className="skeleton" style={{ height: 52 }} />
          </div>
        ) : shiftQuery.isError || !shift ? (
          <div className="banner err">
            {shiftQuery.isError ? shiftQuery.error.message : "Shift data unavailable."}
          </div>
        ) : (
          <>
            <div className="summary-strip">
              <div className="stat-cell">
                <span className="label">Rostered capacity</span>
                <span className="val tabular">{shift.roster.headcount} workers</span>
                <span className="sub">Source: {shift.roster.source.replace("_", " ")}</span>
              </div>
              <div className="stat-cell">
                <span className="label">Applied staffing</span>
                <span className="val tabular">
                  {latestDecision ? `${latestDecision.final ?? latestDecision.applied} workers` : "Pending"}
                </span>
                <span className="sub">
                  {latestDecision ? `${latestDecision.policy} (${latestDecision.phase})` : "Awaiting boundary"}
                </span>
              </div>
              <div className="stat-cell">
                <span className="label">Reported attendance</span>
                <span className="val tabular">
                  {shift.attendance.regular_present} present · {shift.attendance.regular_absent} absent
                </span>
                <span className="sub">Reserves offered: {shift.attendance.reserves_offered}</span>
              </div>
              <div className="stat-cell">
                <span className="label">Inbound orders</span>
                <span className="val tabular">{shift.orders.length}</span>
                <span className="sub">Revision {shift.revision}</span>
              </div>
            </div>

            {shift.opening_status && shift.opening_status.status === "provisional_attendance_pending" && (
              <div className="banner warn">
                <AlertTriangle size={16} aria-hidden="true" />
                <span>
                  <strong>Attendance pending:</strong> Record opening attendance in Edit roster
                  &amp; staffing to finalise today&apos;s automatic reserve decision.
                </span>
              </div>
            )}

            {shift.orders.length === 0 ? (
              <div className="banner info" style={{ marginBottom: 0 }}>
                <span>
                  No inbound orders booked for {selectedDay}. Customers can book open future dates
                  on the New booking page.
                </span>
              </div>
            ) : (
              <div data-testid="shift-orders-list">
                {shift.orders.map((order) => {
                  const completeLabel =
                    order.next_complete_stage === "stock_visible"
                      ? "Completed · Stock visible"
                      : "Completed · Unloading";
                  return (
                    <article
                      key={order.booking_id}
                      className="order-card"
                      data-booking-id={order.booking_id}
                    >
                      <div>
                        <div className="order-title-row">
                          <strong className="tabular">{order.reference || order.booking_id}</strong>
                          <span className="badge neutral">{order.booking_id}</span>
                          <span
                            className={`badge ${
                              order.stage === "completed"
                                ? "ok"
                                : order.at_risk
                                  ? "err"
                                  : order.stage === "expected"
                                    ? "info"
                                    : "warn"
                            }`}
                          >
                            {order.stage.replace("_", " / ")}
                          </span>
                          {order.urgent && <span className="badge err">Urgent</span>}
                        </div>

                        <div className="order-meta tabular">
                          <span>Client: {order.client_name || "Unidentified"}</span>
                          <span>
                            {order.vehicle_format} ({order.cargo_type})
                          </span>
                          <span>
                            Window: {order.arrival_preference} {order.eta ? `(${order.eta})` : ""}
                          </span>
                          <span>
                            Qty:{" "}
                            {order.actual_quantity !== null
                              ? `${order.actual_quantity} ${order.actual_unit} actual`
                              : order.estimated_quantity !== null
                                ? `${order.estimated_quantity} ${order.estimated_unit} est.`
                                : "Unknown"}
                          </span>
                          {order.arrived_at && <span>Gate {myt(order.arrived_at)} MYT</span>}
                          {order.unloading_finished_at && (
                            <span>Unloaded {myt(order.unloading_finished_at)} MYT</span>
                          )}
                          {order.stock_visible_at && <span>Stock visible {myt(order.stock_visible_at)} MYT</span>}
                        </div>
                        {order.roster_estimate.length > 0 && (
                          <div className="order-meta tabular">
                            <strong>Roster estimate · MYT</strong>
                            {order.roster_estimate.map((step) => (
                              <span key={step.stage}>
                                {step.stage === "unloading" ? "Unload" : "Check and put away"} ·{" "}
                                {step.workers} {step.workers === 1 ? "worker" : "workers"} ·{" "}
                                {myt(step.start_at)}–{myt(step.finish_at)}
                              </span>
                            ))}
                          </div>
                        )}

                        {order.at_risk && (
                          <div className="banner warn" style={{ marginTop: 8, marginBottom: 0, padding: "8px 10px" }}>
                            <AlertTriangle size={15} aria-hidden="true" />
                            <span>
                              <strong>At risk:</strong> {order.at_risk.reason}
                              {order.at_risk.earliest_alternative
                                ? ` Suggested next slot: ${order.at_risk.earliest_alternative.day} (${order.at_risk.earliest_alternative.arrival_preference}).`
                                : " No automatic alternative found — review manually."}
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Strictly the 4 permitted manager order actions only */}
                      <div className="order-actions">
                        {order.permitted_actions.includes("arrived") && (
                          <button
                            type="button"
                            className="btn sm primary"
                            disabled={isPending}
                            onClick={() => void handleArrived(order)}
                          >
                            Arrived
                          </button>
                        )}
                        {order.permitted_actions.includes("completed") && (
                          <button
                            type="button"
                            className="btn sm primary"
                            disabled={isPending}
                            onClick={() => setDialog({ type: "complete", order, revision: shift.revision })}
                          >
                            {completeLabel}
                          </button>
                        )}
                        {order.permitted_actions.includes("reschedule") && (
                          <button
                            type="button"
                            className="btn sm"
                            disabled={isPending}
                            onClick={() => void openRescheduleModal(order)}
                          >
                            Reschedule
                          </button>
                        )}
                        {order.permitted_actions.includes("cancelled") && (
                          <button
                            type="button"
                            className="btn sm danger"
                            disabled={isPending}
                            onClick={() => setDialog({ type: "cancel", order, revision: shift.revision })}
                          >
                            Cancelled
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </>
        )}
      </section>
      {dialog && (
        <OrderDialog
          dialog={dialog}
          selectedDay={selectedDay}
          notify={notify}
          close={() => setDialog(null)}
        />
      )}
    </>
  );
}
