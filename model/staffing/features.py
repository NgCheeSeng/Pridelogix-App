"""Public 43-feature observation schema and fixed physical scales for PPO+ inference."""
import numpy as np

from .config import CONTRACT

PUBLIC = (
    "phase cap limit hours weekday month committed disclosed attending absent offered "
    "today_containers today_lorries today_hours next_containers next_lorries next_hours "
    "delayed_containers delayed_lorries delayed_hours backlog_fixed backlog_work yard outside "
    "due24 due48 overdue oldest_lorry active setup_done work_done est_fixed est_work oldest_slack accrued"
).split()
FORECAST = (
    "monthly_containers monthly_lorries monthly_p50 monthly_p90 month_to_date remaining_days busy quiet"
).split()
OBS_NAMES = PUBLIC + FORECAST
LIMIT = OBS_NAMES.index("limit")

# Physical units with fixed scales matching the verified PPO+ checkpoint.
SCALES = np.array(
    [1, 10, 10, 10, 5, 12, 10, 1, 10, 3, 4]
    + [3, 5, 15] * 3
    + [60, 600, 3, 3, 3, 3, 3, 1440, 1, 15, 400, 60, 600, 2880, 1]
    + [50, 50, 200, 200, 200, 30, 1, 1],
    dtype=np.float32,
)
assert len(SCALES) == len(OBS_NAMES)

__all__ = ["CONTRACT", "FORECAST", "LIMIT", "OBS_NAMES", "PUBLIC", "SCALES"]
