import { useQuery } from "@tanstack/react-query";
import { UserCheck } from "lucide-react";
import { useState } from "react";
import { api } from "../../lib/api";
import { useManagerAction, type Notify } from "./useManagerAction";

export function CustomerMatches({ notify }: { notify: Notify }) {
  const { mutate: run, isPending } = useManagerAction(notify);
  const matchesQuery = useQuery({ queryKey: ["customer-matches"], queryFn: api.getCustomerMatches });
  const [matchSelection, setMatchSelection] = useState<Record<string, string>>({});
  const [matchReason, setMatchReason] = useState<Record<string, string>>({});

  const handleMatchDecision = (reviewId: string, action: "link_existing" | "create_new" | "mark_unresolved") =>
    run(async () => {
      await api.decideCustomerMatch(reviewId, {
        action,
        customer_id:
          action === "link_existing"
            ? matchSelection[reviewId] || matchesQuery.data?.customers[0]?.customer_id || null
            : null,
        approve_alias: action !== "mark_unresolved",
        reason: matchReason[reviewId]?.trim() || `Manager decision: ${action}`,
      });
      return { text: "Saved customer match review.", change: "customer-match" };
    });

  return (
    <section className="panel" aria-labelledby="matches-title">
      <div className="panel-header">
        <div>
          <h2 id="matches-title">
            <UserCheck size={16} style={{ marginRight: 6, verticalAlign: -2 }} aria-hidden="true" />
            Customer identity review
          </h2>
          <p>
            Link unfamiliar or ambiguous entered company names to a local customer ID without
            delaying bookings or exposing customer lists on the booking page.
          </p>
        </div>
      </div>

      {matchesQuery.isPending ? (
        <div className="skeleton" style={{ height: 64 }} />
      ) : !matchesQuery.data || matchesQuery.data.reviews.length === 0 ? (
        <p className="field-hint">No customer match reviews pending.</p>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Entered name</th>
                <th>Status</th>
                <th>Link / Action</th>
              </tr>
            </thead>
            <tbody>
              {matchesQuery.data.reviews.map((rev) => (
                <tr key={rev.id}>
                  <td>
                    <strong>{rev.entered_name}</strong>
                    <div className="field-hint">Request: {rev.request_id}</div>
                  </td>
                  <td>
                    <span
                      className={`badge ${
                        rev.status === "pending"
                          ? "warn"
                          : rev.status === "unresolved"
                            ? "neutral"
                            : "ok"
                      }`}
                    >
                      {rev.status}
                    </span>
                    {rev.resolved_customer_id && (
                      <div className="field-hint">ID: {rev.resolved_customer_id}</div>
                    )}
                  </td>
                  <td>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                      <select
                        aria-label={`Select customer for ${rev.entered_name}`}
                        value={matchSelection[rev.id] ?? matchesQuery.data.customers[0]?.customer_id ?? ""}
                        onChange={(e) =>
                          setMatchSelection((prev) => ({ ...prev, [rev.id]: e.target.value }))
                        }
                        style={{ minHeight: 32, padding: "0 8px" }}
                      >
                        {matchesQuery.data.customers.map((c) => (
                          <option key={c.customer_id} value={c.customer_id}>
                            {c.display_name} ({c.customer_id})
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        aria-label={`Reason for ${rev.entered_name}`}
                        placeholder="Reason"
                        value={matchReason[rev.id] ?? ""}
                        onChange={(e) =>
                          setMatchReason((prev) => ({ ...prev, [rev.id]: e.target.value }))
                        }
                        style={{ minHeight: 32, padding: "0 8px", width: 140 }}
                      />
                      <button
                        type="button"
                        className="btn sm primary"
                        disabled={isPending || matchesQuery.data.customers.length === 0}
                        onClick={() => void handleMatchDecision(rev.id, "link_existing")}
                      >
                        Link &amp; approve alias
                      </button>
                      <button
                        type="button" disabled={isPending}
                        className="btn sm"
                        onClick={() => void handleMatchDecision(rev.id, "create_new")}
                      >
                        New ID
                      </button>
                      <button
                        type="button" disabled={isPending}
                        className="btn sm subtle"
                        onClick={() => void handleMatchDecision(rev.id, "mark_unresolved")}
                      >
                        Leave unresolved
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
