import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { api } from "../../lib/api";
import type { ShiftWorkResponse, WeeklyRosterDay } from "../../lib/schemas";
import { useManagerAction, type Notify } from "./useManagerAction";

type Props = { selectedDay: string; shift?: ShiftWorkResponse; notify: Notify };

export function RosterPanel({ selectedDay, shift, notify }: Props) {
  const { mutate: run, isPending } = useManagerAction(notify);
  const weekly = useQuery({ queryKey: ["weekly-roster"], queryFn: api.getWeeklyRoster });
  const [draft, setDraft] = useState<WeeklyRosterDay[] | null>(null);
  const weeklyDraft = draft ?? weekly.data?.days ?? [];
  const [overrideHeadcount, setOverrideHeadcount] = useState("5");
  const [overrideReason, setOverrideReason] = useState("");
  const [attPresent, setAttPresent] = useState("5");
  const [attAbsent, setAttAbsent] = useState("0");
  const [attOffered, setAttOffered] = useState("2");
  const [attReason, setAttReason] = useState("Opening roll call");
  const [staffOverrideCount, setStaffOverrideCount] = useState("5");
  const [staffOverrideReason, setStaffOverrideReason] = useState("");


  const saveWeeklyRoster = () => run(async () => {
    await api.putWeeklyRoster(weeklyDraft.map(({ weekday, headcount, shift_start, shift_end, closed }) =>
      ({ weekday, headcount, shift_start, shift_end, closed })
    ));
    setDraft(null);
    return { text: "Saved weekly roster defaults.", change: "weekly-roster" };
  });

  function saveDateOverride(e: FormEvent) {
    e.preventDefault();
    if (!shift) return;
    run(async () => {
      const result = await api.putRosterOverride(selectedDay, Number(overrideHeadcount),
        overrideReason.trim() || "Date override", shift.revision);
      const risks = result.at_risk_bookings.length;
      const summary = `Saved override (${overrideHeadcount} workers) for ${selectedDay}.`;
      return {
        warning: risks > 0,
        text: risks ? `${summary} ${risks} confirmed order(s) flagged at risk. Review in Shift work.` : summary,
        change: "roster-override",
      };
    });
  }

  const removeDateOverride = () => run(async () => {
    const result = await api.deleteRosterOverride(selectedDay);
    return { text: `Removed date override for ${selectedDay}. Restored ${result.headcount} workers.`, change: "roster" };
  });

  function submitAttendance(e: FormEvent) {
    e.preventDefault();
    run(async () => {
      await api.recordAttendance(selectedDay, {
        regular_present: Number(attPresent), regular_absent: Number(attAbsent),
        reserves_offered: Number(attOffered), reason: attReason.trim(),
      });
      return { text: `Updated attendance for ${selectedDay} and recalculated shift plan.`, change: "attendance" };
    });
  }

  function submitStaffingOverride(e: FormEvent) {
    e.preventDefault();
    if (!shift) return;
    run(async () => {
      await api.applyStaffingOverride(selectedDay, {
        approved_workers: Number(staffOverrideCount), reason: staffOverrideReason.trim(),
        expected_revision: shift.revision,
      });
      setStaffOverrideReason("");
      return { text: `Pinned manager staffing override (${staffOverrideCount} workers) for ${selectedDay}.`, change: "staffing-override" };
    });
  }

  return (
    <>
      <section className="panel" aria-labelledby="override-title">
        <div className="panel-header">
          <div>
            <h2 id="override-title">Date roster override — {selectedDay}</h2>
            <p>
              Change available workers for one date without modifying the rest of the week. Set
              0 to close bookings while keeping existing unarrived orders flagged.
            </p>
          </div>
          {shift && (
            <span className="badge info tabular">
              Active: {shift.roster.headcount} ({shift.roster.source.replace("_", " ")})
            </span>
          )}
        </div>

        <form onSubmit={saveDateOverride} className="form-grid" style={{ alignItems: "end" }}>
          <div className="field">
            <label htmlFor="ov-headcount">Workers available on {selectedDay}</label>
            <input
              id="ov-headcount"
              type="number"
              min={0}
              max={32}
              value={overrideHeadcount}
              onChange={(e) => setOverrideHeadcount(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="ov-reason">Reason</label>
            <input
              id="ov-reason"
              type="text"
              value={overrideReason}
              onChange={(e) => setOverrideReason(e.target.value)}
              placeholder="e.g. Staff leave or training"
            />
          </div>
          <div className="field full" style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
            <button type="submit" disabled={isPending} className="btn primary">
              Save date override
            </button>
            <button type="button" className="btn" onClick={() => void removeDateOverride()}>
              Remove override (restore default)
            </button>
          </div>
        </form>
      </section>

      <section className="panel" aria-labelledby="attendance-title">
        <div className="panel-header">
          <div>
            <h2 id="attendance-title">Daily attendance &amp; manual staffing override — {selectedDay}</h2>
            <p>
              Valid PPO+ staffing decisions apply automatically. Record attendance changes or
              pin an explicit manager staffing override below.
            </p>
          </div>
        </div>

        <form onSubmit={submitAttendance} className="form-grid" style={{ marginBottom: 18 }}>
          <div className="field">
            <label htmlFor="att-present">Regulars present</label>
            <input
              id="att-present"
              type="number"
              min={0}
              max={32}
              value={attPresent}
              onChange={(e) => setAttPresent(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="att-absent">Regulars absent</label>
            <input
              id="att-absent"
              type="number"
              min={0}
              max={32}
              value={attAbsent}
              onChange={(e) => setAttAbsent(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="att-offered">Reserves offered</label>
            <input
              id="att-offered"
              type="number"
              min={0}
              max={32}
              value={attOffered}
              onChange={(e) => setAttOffered(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="att-reason">Note</label>
            <input
              id="att-reason"
              type="text"
              value={attReason}
              onChange={(e) => setAttReason(e.target.value)}
            />
          </div>
          <div className="field full">
            <div>
              <button type="submit" disabled={isPending} className="btn primary">
                Record attendance &amp; recalculate
              </button>
            </div>
          </div>
        </form>

        <form onSubmit={submitStaffingOverride} className="form-grid" style={{ paddingTop: 14, borderTop: "1px solid var(--line)" }}>
          <div className="field">
            <label htmlFor="so-count">Pinned manager staffing override</label>
            <input
              id="so-count"
              type="number"
              min={0}
              max={32}
              value={staffOverrideCount}
              onChange={(e) => setStaffOverrideCount(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="so-reason">Override reason *</label>
            <input
              id="so-reason"
              type="text"
              required
              value={staffOverrideReason}
              onChange={(e) => setStaffOverrideReason(e.target.value)}
              placeholder="Required reason for pinning staffing count"
            />
          </div>
          <div className="field full">
            <div>
              <button type="submit" className="btn" disabled={isPending || !staffOverrideReason.trim()}>
                Pin manager override
              </button>
            </div>
          </div>
        </form>

        {shift && shift.staffing_decisions.length > 0 && (
          <div className="table-wrap" style={{ marginTop: 16 }}>
            <table className="data-table tabular">
              <thead>
                <tr>
                  <th>Rev</th>
                  <th>Phase</th>
                  <th>Policy</th>
                  <th>Cap</th>
                  <th>Raw rec</th>
                  <th>Applied</th>
                  <th>Reason</th>
                </tr>
              </thead>
              <tbody>
                {shift.staffing_decisions.map((d) => (
                  <tr key={`${d.phase}-${d.revision}`}>
                    <td>{d.revision}</td>
                    <td>{d.phase}</td>
                    <td>
                      <span className={`badge ${d.policy === "PPO+" ? "ok" : "info"}`}>{d.policy}</span>
                    </td>
                    <td>{d.cap}</td>
                    <td>{d.recommended ?? "—"}</td>
                    <td>{d.final ?? d.applied}</td>
                    <td>{d.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="panel" aria-labelledby="weekly-title">
        <div className="panel-header">
          <div>
            <h2 id="weekly-title">Weekly default roster (Monday–Sunday)</h2>
            <p>Applies to all future dates that do not have an explicit date override.</p>
          </div>
          <button type="button" className="btn primary" disabled={isPending || !weeklyDraft.length} onClick={saveWeeklyRoster}>
            Save weekly defaults
          </button>
        </div>

        <div className="table-wrap">
          <table className="data-table tabular">
            <thead>
              <tr>
                <th>Day</th>
                <th>Open</th>
                <th>Workers</th>
                <th>Shift hours</th>
              </tr>
            </thead>
            <tbody>
              {weeklyDraft.map((row, idx) => (
                <tr key={row.weekday}>
                  <td>{row.label ?? `Day ${row.weekday}`}</td>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`${row.label} open`}
                      checked={!row.closed}
                      onChange={(e) =>
                        setDraft(weeklyDraft.map((item, i) =>
                            i === idx
                              ? {
                                  ...item,
                                  closed: !e.target.checked,
                                  headcount: e.target.checked ? Math.max(2, item.headcount) : 0,
                                }
                              : item
                          )
                        )
                      }
                    />
                  </td>
                  <td>
                    <input
                      type="number"
                      min={0}
                      max={32}
                      disabled={row.closed}
                      aria-label={`${row.label} workers`}
                      value={row.headcount}
                      onChange={(e) =>
                        setDraft(weeklyDraft.map((item, i) =>
                            i === idx ? { ...item, headcount: Number(e.target.value) } : item
                          )
                        )
                      }
                      style={{ width: 80, minHeight: 34, padding: "0 8px" }}
                    />
                  </td>
                  <td>
                    {row.closed ? "Closed" : `${row.shift_start}–${row.shift_end}`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
