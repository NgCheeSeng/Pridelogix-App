# PrideLogix App · Inbound Booking & Staffing

Clean, deployment-ready local warehouse booking and inbound staffing system for PrideLogix.

- **Plain startup**: Launches cleanly with a well-structured empty database inside `database\schedule.db` (no pre-loaded fake demo orders).
- **Operations log importer**: Validates and imports PrideLogix warehouse operation logs (`.sqlite`), archives copies under `database\imports\`, automatically builds causal monthly forecasts, and activates **PPO+ staffing** + **OR-Tools CP-SAT crew scheduling** for live shifts and rolling 7-day / next-month advance predictions.
- **Self-contained local storage**: All data, backups, imported logs, blank templates, and runtime logs live directly under `database\` inside this system folder.
- **Offline & local**: Runs strictly on `127.0.0.1` in Malaysia time (`Asia/Kuala_Lumpur`) with no external network requests.

See [Models & algorithms](model/README.md), [Database guide](database/README.md), [Operations log schema](pridelogix/data/README.md), and [Partner guide](pridelogix/backend/packaging/PARTNER_GUIDE.md).

## How the Models & Algorithms Work

1. **Demand Forecasting (`model/forecasting/outlook.py`)**: Derives strictly causal weekday arrival patterns, seasonal monthly warehouse totals (`P10`/`P50`/`P90` workload hours), and recurring customer windows from imported operations logs in `database\schedule.db`.
2. **PPO+ Staffing Policy (`model/staffing/policy.py` + `model/artifacts/ppo-plus/`)**: Runs a verified `MaskablePPO` DRL policy over 43 causal features with hard legal action masking to recommend daily regular headcount (`COMMIT`) and opening reserve call-ins (`REVISE`).
3. **OR-Tools CP-SAT Crew & Capacity Solver (`pridelogix/backend/crew_scheduler.py`)**: Converts staffing headcounts into verified single-bay + parallel post-unload crew plans, enforces the smallest-feasible-increase commitment safeguard (respecting manager overrides), calculates exact public calendar availability, and recommends cross-day rescheduling alternatives for at-risk orders.

Full technical architecture and execution triggers are documented in [model/README.md](model/README.md).

## Folder Layout

```text
Pridelogix-App/
├── config/                   # Warehouse operating rules (warehouse.toml)
├── database/                 # Active DB (schedule.db), backups/, imports/, templates/, logs/
├── model/
│   ├── artifacts/ppo-plus/   # Verified PPO+ checkpoint weights & SHA-256 contract
│   ├── forecasting/          # Rolling 7-day & next-month demand forecasting
│   └── staffing/             # PPO+ config, 43-feature contract, and masked policy inference
├── pridelogix/               # Backend API, CP-SAT scheduler, log importer, React frontend, EXE packager
├── website_deployment/       # Core FastAPI app & SQLite persistence layer
└── requirements.txt          # Minimal runtime Python dependencies
```

## Run from source (Windows Command Prompt or PowerShell)

Requires Python 3.12 and Node.js (npm) once for initial setup:

```cmd
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m pip check
npm.cmd --prefix .\pridelogix\frontend ci
npm.cmd --prefix .\pridelogix\frontend run build
.\.venv\Scripts\python.exe -B -m pridelogix.backend.packaging.launcher --check-inference
```

Launch PrideLogix (automatically uses `.\database\schedule.db` inside this folder):

```cmd
.\.venv\Scripts\python.exe -B -m pridelogix.backend.packaging.launcher
```

Optionally import an operations log directly on launch:

```cmd
.\.venv\Scripts\python.exe -B -m pridelogix.backend.packaging.launcher --import-history "C:\path\to\operations-log.sqlite"
```

Stop cleanly via **Advance planning & system → Exit PrideLogix** (or `Ctrl+C`).

## Build standalone Windows executable (`PrideLogix.exe`)

Builds a self-contained folder that runs on Windows x64 without Python or Node installed (stores its database under `<AppFolder>\database\`):

```cmd
.\.venv\Scripts\python.exe -m pip install -r pridelogix\backend\packaging\requirements-build.txt
.\.venv\Scripts\python.exe -B -m pridelogix.backend.packaging.build --out .\release
```
