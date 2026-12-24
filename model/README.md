# PrideLogix Models & Decision Algorithms

This directory contains the **runtime inference models and forecasting logic** used by PrideLogix App. All offline training scripts, simulators, and coursework evaluation suites live separately in the `DRL-Pridelogix` archive repository.

---

## 1. Folder Architecture

```text
model/
├── artifacts/                  # Built-in default weights & SHA-256 verification contracts
│   └── ppo-plus/
│       ├── manifest.json       # Feature order, scales, action contract, and model digest
│       ├── protocol.json       # Training scaling constant (K) and protocol digest
│       └── checkpoints/
│           └── ppo-on-13.zip   # Built-in default sb3-contrib MaskablePPO policy weights
├── forecasting/                # Demand & workload forecasting domain
│   └── outlook.py              # Two-week staffing outlook & next-month customer/warehouse summary
└── staffing/                   # Hot-pluggable DRL staffing policy inference domain
    ├── config.py               # Warehouse rules loader (config/warehouse.toml) & SHA-256 helpers
    ├── features.py             # 43-feature (`v4.two-phase.1`) & 45-feature (`two-phase.2`) contracts
    └── policy.py               # Manifest-driven hot-plug MaskablePPO / MaskableDoubleDQN loader
```

---

## 2. How the Models & Algorithms Work Together

PrideLogix combines **three complementary layers**—each solving the part of warehouse scheduling it is best suited for:

```text
  Imported Operations Log (database/schedule.db, strictly causal as_of cutoff)
        │
        ├──► 1. Demand Forecaster (model/forecasting/outlook.py + pridelogix/backend/forecasting.py)
        │       • Learns per-weekday arrival rates & seasonal monthly volumes (P10 / P50 / P90)
        │       • Separates confirmed bookings, expected unbooked arrivals, and carried backlog
        │       • Produces monthly arrival forecast issues (`forecast_issues`) + customer patterns
        │
        ├──► 2. PPO+ Staffing Policy (model/staffing/policy.py + model/artifacts/ppo-plus/)
        │       • Deep Reinforcement Learning (`MaskablePPO`) trained for sequential 2-phase staffing:
        │           - Phase 0 (COMMIT, previous close): choose regular shift headcount
        │           - Phase 1 (REVISE, 08:00 opening): choose reserve workers to call in after absences
        │       • Consumes 43 strictly causal features (bookings, backlog, deadlines, yard, monthly forecast)
        │       • Applies hard legal action masking (`[min_workers, max_workers]`) so illegal counts are impossible
        │
        └──► 3. OR-Tools CP-SAT Crew & Capacity Solver (pridelogix/backend/crew_scheduler.py)
                • Converts the PPO+ headcount into a verified single-bay + parallel post-unload schedule
                • Enforces physical invariants: 1 unloading bay + 30-min bay release buffer, disjoint
                  worker assignments, qualifications, shift hours, and power-law pace `(workers / 4)^0.65`
                • Commitment Safeguard: if PPO+ headcount would miss a confirmed deadline, CP-SAT proves
                  and applies the smallest feasible worker increase within roster/reserve limits (while
                  respecting explicit manager overrides)
                • Powers public booking calendar capacity (`/api/v1/availability`) and at-risk rescheduling
```

---

## 3. Where Each Algorithm Executes in the Application

| System Trigger / Screen | Forecasting (`model/forecasting`) | PPO+ Policy (`model/staffing`) | CP-SAT Solver (`pridelogix/backend/crew_scheduler.py`) |
| --- | --- | --- | --- |
| **Operations Log Import** (`Import operations log (.sqlite)`) | Computes & publishes causal monthly arrival forecasts (`current` + `next` month) into `forecast_issues`. | Unlocked automatically once a monthly forecast exists; immediately refreshes due shift plans. | — |
| **Advance Planning · Next 7 Days** (`/api/v1/outlook`) | Projects confirmed bookings, expected additions, carried backlog, and reference workload hours per day. | Runs `COMMIT` inference (plus what-if `REVISE` reserve call-in if 1 regular worker is absent) for each open day. | Verifies minimum feasible workers, flags staffing shortfalls separately from single-bay conflicts, and checks commitment safeguard. |
| **Advance Planning · Next Month** (`/api/v1/outlook`) | Summarizes next calendar month warehouse totals (containers, lorries, cartons, pallets, P10/P50/P90 hours, busy/normal/quiet regime) and per-customer stated vs. observed windows. | Uses the monthly arrival forecast as 8 of its 43 observation inputs. | — |
| **Live Shift Boundaries** (`clock_engine.py`: close `COMMIT` & 08:00 `REVISE`) | Supplies the published monthly arrival forecast issue for the service month. | Selects regular crew at previous close and reserve call-ins when opening attendance/absences are recorded. | Verifies that the selected crew protects confirmed commitments; scales up minimally if needed or flags bay/cap risk. |
| **Customer Booking Calendar & Admission** (`/api/v1/availability`, `/api/v1/bookings`) | — *(forecasts never reserve public booking slots)* | — | Proves exact remaining places for the selected vehicle/cargo/window on each date and prevents overbooking. |
| **Shift Work & At-Risk Rescheduling** (`/api/v1/shifts/{day}`, `/reschedule`) | — | Shows applied policy decision, raw recommendation, and revision audit trail. | Generates stage-by-stage crew & finish estimates, flags unarrived at-risk orders, and finds earliest feasible cross-day alternatives. |

---

## 4. Safety, Causality & Fallback Guarantees

- **Strict Causality:** Every feature vector and forecast uses only facts disclosed at or before the current Malaysia time (`recorded_at <= as_of`). Future arrivals, unrecorded actual quantities, or later cancellations never leak into earlier plans.
- **Integrity Verification & Hot-Plugging:** Before activating any built-in or uploaded model (`MaskablePPO` or `MaskableDoubleDQN`, across both 43-feature `v4.two-phase.1` and 45-feature `pridelogix.staffing.two-phase.2` contracts), `model/staffing/policy.py` verifies its SHA-256 digest, observation/action dimensions, legal mask bounds, and a live COMMIT/REVISE smoke test. Custom models live under `database/models/` and can be hot-swapped live via **Operations Settings → DRL Staffing Model (Hot-Plug)** or `PRIDELOGIX_PPO_RUN` without rebuilding `PrideLogix.exe`.
- **Graceful Fallback:** On a brand-new plain database (before any operations log is imported) or if a checkpoint file is missing, the system never crashes or fabricates data—it transparently labels decisions as `booking-only` (using deterministic workload sizing guarded by CP-SAT) until an operations log is imported.
- **Human-in-the-Loop Control:** Explicit manager overrides are pinned across automatic clock refreshes, and no policy or solver can automatically cancel or silently move a customer's confirmed booking.
