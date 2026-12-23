# PrideLogix — Offline Inbound Booking & Staffing Guide

## 1. Starting the Application

1. Keep the entire `PrideLogix` application folder together (do not move `PrideLogix.exe` out of its folder).
2. Double-click **`PrideLogix.exe`** (or run `python -B -m pridelogix.backend.packaging.launcher` from source). No internet connection or cloud login is required.
3. Wait a few seconds while PrideLogix initializes the local SQLite database inside `database\schedule.db` and verifies the `PPO+` staffing model and `OR-Tools CP-SAT` crew solver. Your browser will open automatically to the **Manager workspace** (`http://127.0.0.1:8000/`).
4. Open **New booking** from the top navigation bar (or `http://127.0.0.1:8000/booking`). Both pages share the same local database and update automatically.

## 2. System Database Layout

All operational data lives directly inside the `database\` subfolder of this application:

- Active database: `database\schedule.db`
- Local backups: `database\backups\`
- Archived imported operations logs: `database\imports\`
- Blank operations log template: `database\templates\PrideLogix-operations-log-template.sqlite`
- Runtime log (free of customer PII): `database\logs\pridelogix.log`

## 3. Importing Warehouse Operations Logs & Backing Up

- **Blank log template**: Open **Advance planning & system** → click **Blank log template** (or copy `database\templates\PrideLogix-operations-log-template.sqlite`) and populate it following `pridelogix\data\README.md`.
- **Import an operations log**: Open **Advance planning & system** → click **Import operations log (.sqlite)** → choose your `.sqlite` file. The app validates the file atomically, archives a copy in `database\imports\`, builds causal monthly arrival forecasts, and activates live **PPO+** staffing predictions immediately. Repeating an identical import is ignored without duplicates.
- **Create a backup**: Click **Create backup** under **Advance planning & system**.
- **Restore a backup**: Click **Exit PrideLogix**, wait for the server to stop, copy the chosen backup `.sqlite` over `database\schedule.db` (keeping a copy of the previous file), and relaunch.

## 4. Closing Safely

- Use **Exit PrideLogix** under **Advance planning & system** (or `Ctrl+C` in the launcher window) so SQLite WAL checkpoints flush cleanly.
- Launching a second time while already running safely reopens your browser to the active instance instead of starting a conflicting database writer.
