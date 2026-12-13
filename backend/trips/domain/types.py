"""Core value types shared by the domain modules."""

from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import datetime
from enum import Enum, IntEnum

from trips.errors import InvalidWeatherValue


@dataclass(frozen=True, slots=True)
class LatLng:
    lat: float
    lon: float


class RiskLevel(IntEnum):
    """Ordered risk scale; the integer value is also the score used for averages."""

    LOW = 0
    MODERATE = 1
    HIGH = 2
    SEVERE = 3
    NO_TRAVEL = 4

    @property
    def api_value(self) -> str:
        return self.name.lower()


class AnalysisStatus(str, Enum):
    COMPLETE = "complete"
    PARTIAL = "partial"
    BLOCKED = "blocked"
    INSUFFICIENT = "insufficient"


@dataclass(frozen=True, slots=True)
class WeatherSample:
    """Weather at one place and time, already in the units the risk rules use.

    wind_mph: sustained 10 m wind speed.
    rain_in_hr: liquid rain intensity (rain + showers), inches per hour.
    snow_in_hr: snowfall intensity, inches of snow per hour.
    """

    wind_mph: float
    rain_in_hr: float
    snow_in_hr: float
    forecast_time: datetime

    def __post_init__(self) -> None:
        for name in ("wind_mph", "rain_in_hr", "snow_in_hr"):
            value = getattr(self, name)
            if not math.isfinite(value) or value < 0:
                raise InvalidWeatherValue(f"{name} must be a finite, non-negative number (got {value!r})")
