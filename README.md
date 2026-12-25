# PrideLogix App · Inbound Operations & AI Staffing

Clean, deployment-ready local inbound warehouse scheduling and AI staffing system for PrideLogix.

- **One-click Windows app (no Python or coding required)**: Download the standalone Windows x64 package below, extract it, and double-click `PrideLogix.exe`.
- **Plain startup**: Launches cleanly with an empty, well-structured SQLite database inside `database\schedule.db` (no pre-loaded fake demo orders).
- **Operations log importer**: Validates and imports PrideLogix warehouse operations logs (`.sqlite`) under **Operations Settings**, archives copies under `database\imports\`, builds causal monthly forecasts, and activates **PPO+ staffing** + **OR-Tools CP-SAT crew scheduling** across live shifts, two-week advance planning, and 24-month next-month advisories.
- **Hot-pluggable DRL staffing policies**: Ships with verified **PPO+** (`ppo-on-13.zip`) by default and supports live hot-swapping any verified `MaskablePPO` or `MaskableDoubleDQN` checkpoint or manifest bundle (`.zip`, across both 43-feature `v4.two-phase.1` and 45-feature `pridelogix.staffing.two-phase.2` contracts) via **Operations Settings → DRL Staffing Model (Hot-Plug)** or `database\models\` — zero rebuild and zero restart required.
- **Self-contained & 100% offline**: Runs strictly on `127.0.0.1` in Malaysia time (`Asia/Kuala_Lumpur`) with zero external network requests; all data, backups, imported logs, hot-plugged models, templates, and logs live under `database\`.

See [Models & algorithms](model/README.md), [Database guide](database/README.md), [Operations log schema](pridelogix/data/README.md), and [Partner guide](pridelogix/backend/packaging/PARTNER_GUIDE.md).

## Quick Start — Standalone Windows x64 App (No Coding Required)

Download the pre-built standalone Windows x64 bundle (`PrideLogix-Windows-x64.zip`, `231.55 MB` — includes embedded Python 3.12 runtime, PyTorch CPU, OR-Tools CP-SAT, verified PPO+ default model + hot-plug DRL loader, backend, compiled React UI, and blank operations log template):

- **Download (`PrideLogix-Windows-x64.zip`):** [Google Drive — PrideLogix Windows x64 Standalone Package](https://drive.google.com/drive/folders/1DKDd_2VL3_JxM-CcjJkWr8oyTI2dn9wi?usp=drive_link)
- **SHA-256:** `82e7e321d28979c0125d8796f5381cdd4dbe2f3bc657d057d60ef97fa588e607`

### Run on a Vanilla Windows x64 PC

1. Extract `PrideLogix-Windows-x64.zip` to a folder on your PC (keep `PrideLogix.exe` and the `_internal\` folder together).
2. Double-click **`PrideLogix.exe`**. *(On first launch, if Windows Defender SmartScreen shows "Windows protected your PC" for an unsigned local app, click **More info → Run anyway**.)*
3. Wait a few seconds while PrideLogix initializes a clean empty `database\schedule.db` and verifies the bundled PPO+ model and CP-SAT solver. Your browser will open automatically to `http://127.0.0.1:8000/`.
4. Open **Operations Settings** in the top navigation bar to download the blank operations log template or import your warehouse `.sqlite` operations log.
5. Close cleanly via **Operations Settings → Exit PrideLogix** (or `Ctrl+C` in the console window).

## Application Overview

- **Workspace (`/`)**:
  - **Shift Work**: Weekly Mon–Sat completeness calendar with per-day progress bars and compact booking cards, plus a selected-day operations deck (`Arrived`, `Completed`, `Reschedule`, `Cancelled`).
  - **Roster & Staffing**: Compact next-week fixed Mon–Fri / Saturday headcount & reserve pool setup and number-only daily attendance entry.
  - **Advance Planning**: Two-week (**This Week Remaining** + **Next Week Mon–Sat**) PPO+ staffing comparison with explicit `Policy Δ` differences vs. roster cap and CP-SAT minimum, plus a concise **24-Month Next Month Workload Advisory**.
- **Client Analysis (`/clients`)**:
  - **Client Analysis**: Per-client monthly workload share, next-month demand forecasts, and stated-vs-observed arrival window mismatch flags.
  - **Client Lookup**: Alphabetical client directory, direct local SQLite profile & preference editing, approved alias manager, atomic duplicate-client merge cleanup, and full chronological order history.
  - **Identity Review**: Grouped unmatched company names resolved atomically without duplicate ID spawning.
- **Operations Settings (`/settings`)**: Drag-and-drop `.sqlite` operations log importer (17-table exchange format), blank template download, one-click **Database backups & restore** (live atomic SQLite backup, download, and restore with automatic `pre-restore` safety copy), live **DRL Staffing Model (Hot-Plug)** uploader & switcher (`MaskablePPO` / `MaskableDoubleDQN`), forecast refresh, model/solver/DB health cards, import audit ledger, and safe shutdown.
- **`+ Manual Booking` (`/booking`)**: Manual inbound booking entry and calendar capacity testing.

## How the Models & Algorithms Work

1. **Demand Forecasting (`model/forecasting/outlook.py`)**: Derives strictly causal weekday arrival patterns, seasonal monthly warehouse totals (`P10`/`P50`/`P90` workload hours), and recurring customer windows from imported operations logs in `database\schedule.db`.
2. **Hot-Pluggable DRL Staffing Policy (`model/staffing/policy.py` + `model/artifacts/ppo-plus/` + `database/models/`)**: Runs verified `MaskablePPO` or `MaskableDoubleDQN` DRL policies over 43-feature (`v4.two-phase.1`) or 45-feature (`pridelogix.staffing.two-phase.2`) causal contracts with hard legal action masking to recommend daily regular headcount (`COMMIT`) and opening reserve call-ins (`REVISE`). New checkpoints or full manifest bundles can be uploaded and switched live in Operations Settings without rebuilding.
3. **OR-Tools CP-SAT Crew & Capacity Solver (`pridelogix/backend/crew_scheduler.py`)**: Converts staffing headcounts into verified single-bay + parallel post-unload crew plans, enforces the smallest-feasible-increase commitment safeguard (respecting manager overrides), calculates exact public calendar availability, and recommends cross-day rescheduling alternatives for at-risk orders.

Full technical architecture and execution triggers are documented in [model/README.md](model/README.md).

## Folder Layout

```text
Pridelogix-App/
├── config/                   # Warehouse operating rules (warehouse.toml)
├── database/                 # Active DB (schedule.db), backups/, imports/, models/, templates/, logs/
├── model/
│   ├── artifacts/ppo-plus/   # Built-in default PPO+ checkpoint weights & SHA-256 contract
│   ├── forecasting/          # Two-week & next-month demand forecasting
│   └── staffing/             # Hot-plug MaskablePPO/DQN loader & 43/45-feature contracts
├── pridelogix/               # Backend API, CP-SAT scheduler, log importer, React frontend, EXE packager
├── website_deployment/       # Core FastAPI app & SQLite persistence layer
└── requirements.txt          # Minimal runtime Python dependencies
```

## Run from Source (Windows Command Prompt or PowerShell)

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

Stop cleanly via **Operations Settings → Exit PrideLogix** (or `Ctrl+C`).

## Rebuild Standalone Windows Executable (`PrideLogix.exe`)

Builds a self-contained folder under `.\release\PrideLogix-Windows-x64\` that runs on Windows x64 without Python or Node installed:

```cmd
.\.venv\Scripts\python.exe -m pip install -r pridelogix\backend\packaging\requirements-build.txt
.\.venv\Scripts\python.exe -B -m pridelogix.backend.packaging.build --out .\release
```
