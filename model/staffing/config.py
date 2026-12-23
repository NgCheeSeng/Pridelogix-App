"""Runtime warehouse configuration, contract constants, and SHA-256 helpers."""
import hashlib
import json
import tomllib
from datetime import date
from pathlib import Path
from zoneinfo import ZoneInfo

from pydantic import BaseModel, ConfigDict, Field, model_validator
from pridelogix.inbound import DURATIONS

ROOT = Path(__file__).resolve().parents[2]
MYT = ZoneInfo("Asia/Kuala_Lumpur")
VERSION = "inbound-staffing-v4"
CONTRACT = "v4.two-phase.1"


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False)


def digest(value):
    return hashlib.sha256(canonical(value).encode()).hexdigest()


def sha(path):
    with Path(path).open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def read(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


class Settings(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class Warehouse(Settings):
    alpha: float = Field(gt=0)
    yard: int = Field(gt=0)
    max_headcount: int = Field(gt=0)
    closures: tuple[date, ...]
    lorry_bonus: int
    risk_bonus: int
    overdue_bonus: int
    risk_minutes: int
    deadline: int = Field(gt=0)
    grid: int = Field(gt=0)
    weekday_close: int
    saturday_close: int
    open_minute: int
    pickup: tuple[int, int]
    loose: tuple[tuple[int, int, int], ...]
    palletised: tuple[int, int, int]
    lorry: tuple[tuple[int, int, int], ...]

    @model_validator(mode="after")
    def confirm(self):
        if (self.loose != tuple(DURATIONS[k, "loose"] for k in ("20ft", "40ft", "40ft_high_cube"))
                or self.palletised != DURATIONS["20ft", "palletised"]
                or self.lorry != tuple(DURATIONS["truck_lorry", k] for k in ("palletised", "loose"))):
            raise ValueError("Duration contract differs from shared manager estimates")
        if not self.open_minute < self.saturday_close <= self.weekday_close < 1440 or 60 % self.grid:
            raise ValueError("Invalid operating calendar")
        return self


def config(name, cls):
    return cls.model_validate(tomllib.loads((ROOT / "config" / (name + ".toml")).read_text(encoding="utf-8")))


W = config("warehouse", Warehouse)
