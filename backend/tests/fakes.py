"""Deterministic stand-ins for the routing and weather providers."""

from __future__ import annotations

import itertools
import threading
from collections.abc import Callable, Sequence
from datetime import datetime, timedelta, timezone

from trips.domain.geo import destination_point, haversine_miles, initial_bearing_degrees
from trips.domain.types import LatLng
from trips.domain.weather import HourlySeries, HourlyValues
from trips.providers.routing.base import ProviderRoute
from trips.providers.weather.base import ForecastBatchResult

DEPARTURE = datetime(2026, 12, 14, 14, 0, tzinfo=timezone.utc)


def line_through(*waypoints: LatLng, step_miles: float = 1.0) -> tuple[LatLng, ...]:
    """A densified great-circle path through the waypoints."""
    points = [waypoints[0]]
    for a, b in itertools.pairwise(waypoints):
        length = haversine_miles(a, b)
        steps = max(1, round(length / step_miles))
        bearing = initial_bearing_degrees(a, b)
        points.extend(destination_point(a, bearing, length * i / steps) for i in range(1, steps))
        points.append(b)
    return tuple(points)


def make_route(*waypoints: LatLng, mph: float = 60.0, name: str = "I-1") -> ProviderRoute:
    points = line_through(*waypoints)
    miles = sum(haversine_miles(a, b) for a, b in itertools.pairwise(points))
    return ProviderRoute(points, miles, miles / mph * 3600, (), (name,))


class FakeRouting:
    """Primary request returns `primary`; each via request pops the next item of `detours`."""

    def __init__(
        self,
        primary: Sequence[ProviderRoute],
        detours: Sequence[ProviderRoute | Exception] = (),
        on_call: Callable[[], None] | None = None,
    ) -> None:
        self.primary = list(primary)
        self.detours = list(detours)
        self.on_call = on_call
        self.calls: list[LatLng | None] = []
        self._lock = threading.Lock()

    def routes(
        self,
        origin: LatLng,
        destination: LatLng,
        *,
        vehicle_weight_tonnes: float,
        alternates: int = 0,
        via: LatLng | None = None,
    ) -> list[ProviderRoute]:
        if self.on_call:
            self.on_call()
        with self._lock:
            self.calls.append(via)
            if via is None:
                return list(self.primary)
            if not self.detours:
                return []
            item = self.detours.pop(0)
        if isinstance(item, Exception):
            raise item
        return [item]


WeatherFn = Callable[[LatLng, datetime], HourlyValues]


def calm(_cell: LatLng, _hour: datetime) -> HourlyValues:
    return HourlyValues(wind_mph=10.0, rain_in=0.0, showers_in=0.0, snowfall_in=0.0)


class FakeWeather:
    """Hourly series from `values(cell, hour)`; cells matching `fails` come back as None."""

    def __init__(
        self,
        values: WeatherFn = calm,
        fails: Callable[[LatLng], bool] = lambda _cell: False,
        start: datetime = DEPARTURE - timedelta(hours=2),
        hours: int = 120,
    ) -> None:
        self.values = values
        self.fails = fails
        self.start = start
        self.hours = hours
        self.requested: list[list[LatLng]] = []

    def uncached_count(self, locations: Sequence[LatLng]) -> int:
        return len(locations)

    def hourly_forecasts(self, locations: Sequence[LatLng]) -> ForecastBatchResult:
        self.requested.append(list(locations))
        series: list[HourlySeries | None] = []
        for cell in locations:
            if self.fails(cell):
                series.append(None)
                continue
            hours = (self.start + timedelta(hours=h) for h in range(self.hours))
            series.append({hour: self.values(cell, hour) for hour in hours})
        errors = ["simulated outage"] if any(s is None for s in series) else []
        return ForecastBatchResult(series, errors)
