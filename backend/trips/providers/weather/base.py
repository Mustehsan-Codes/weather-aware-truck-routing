from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Protocol

from trips.domain.types import LatLng
from trips.domain.weather import HourlySeries


@dataclass(frozen=True)
class ForecastBatchResult:
    """Hourly series per requested location (None where data couldn't be obtained)."""

    series: list[HourlySeries | None]
    errors: list[str] = field(default_factory=list)


class WeatherProvider(Protocol):
    def uncached_count(self, locations: Sequence[LatLng]) -> int:
        """How many of these locations would need a fresh API call."""
        ...

    def hourly_forecasts(self, locations: Sequence[LatLng]) -> ForecastBatchResult: ...
