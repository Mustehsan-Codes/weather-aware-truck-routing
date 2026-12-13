"""Open-Meteo hourly forecasts (free, non-commercial tier; data CC BY 4.0).

Every response is validated before use: units, time zone, array lengths and
hourly timestamps. Values are indexed by timestamp, so a truncated or gappy
response simply leaves those hours missing; nothing is filled in.
"""

from __future__ import annotations

import logging
from collections.abc import Sequence
from datetime import datetime, timezone
from typing import Any, Protocol

from trips.domain.types import LatLng
from trips.domain.weather import HourlySeries, HourlyValues
from trips.errors import ProviderError, WeatherUnavailable
from trips.providers.http import HttpClient
from trips.providers.weather.base import ForecastBatchResult

logger = logging.getLogger(__name__)

# The default horizon is 7 days; departures can be a week out plus the trip
# and the 48 h heatmap window, so the full 16-day forecast is requested.
FORECAST_DAYS = 16
HOURLY_VARIABLES = ("wind_speed_10m", "rain", "showers", "snowfall")
EXPECTED_UNITS = {"wind_speed_10m": "mp/h", "rain": "inch", "showers": "inch", "snowfall": "inch"}
BATCH_SIZE = 100
CACHE_TTL_SECONDS = 30 * 60


class Cache(Protocol):
    def get(self, key: str, default: Any = None) -> Any: ...
    def set(self, key: str, value: Any, timeout: float | None = ...) -> None: ...


class InvalidForecast(ValueError):
    pass


def cache_key(location: LatLng) -> str:
    return f"open-meteo:{location.lat:.2f},{location.lon:.2f}"


def parse_location(payload: dict[str, Any]) -> HourlySeries:
    """Validate one location's response and index its values by UTC hour."""
    if payload.get("utc_offset_seconds") != 0:
        raise InvalidForecast("response is not in UTC")
    units = payload.get("hourly_units") or {}
    for variable, unit in EXPECTED_UNITS.items():
        if units.get(variable) != unit:
            raise InvalidForecast(f"{variable} unit is {units.get(variable)!r}, expected {unit!r}")

    hourly = payload.get("hourly") or {}
    times = hourly.get("time")
    if not isinstance(times, list) or not times:
        raise InvalidForecast("missing hourly timestamps")
    columns: dict[str, list[Any]] = {}
    for variable in HOURLY_VARIABLES:
        column = hourly.get(variable)
        if not isinstance(column, list) or len(column) != len(times):
            raise InvalidForecast(f"{variable} length does not match timestamps")
        columns[variable] = column

    series: HourlySeries = {}
    previous: datetime | None = None
    for index, raw_time in enumerate(times):
        moment = datetime.fromisoformat(raw_time).replace(tzinfo=timezone.utc)
        if moment.minute or moment.second:
            raise InvalidForecast(f"timestamp {raw_time} is not on the hour")
        if previous is not None and moment <= previous:
            raise InvalidForecast("timestamps are not strictly increasing")
        previous = moment
        series[moment] = HourlyValues(
            wind_mph=_number(columns["wind_speed_10m"][index]),
            rain_in=_number(columns["rain"][index]),
            showers_in=_number(columns["showers"][index]),
            snowfall_in=_number(columns["snowfall"][index]),
        )
    return series


def _number(value: Any) -> float | None:
    if value is None or isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return float(value)


class OpenMeteoWeatherProvider:
    def __init__(self, http: HttpClient, url: str, cache: Cache) -> None:
        self.http = http
        self.url = url
        self.cache = cache

    def uncached_count(self, locations: Sequence[LatLng]) -> int:
        return sum(1 for location in locations if self.cache.get(cache_key(location)) is None)

    def hourly_forecasts(self, locations: Sequence[LatLng]) -> ForecastBatchResult:
        results: dict[int, HourlySeries | None] = {}
        to_fetch: list[int] = []
        for index, location in enumerate(locations):
            cached = self.cache.get(cache_key(location))
            if cached is None:
                to_fetch.append(index)
            else:
                results[index] = cached

        errors: list[str] = []
        for start in range(0, len(to_fetch), BATCH_SIZE):
            batch = to_fetch[start : start + BATCH_SIZE]
            try:
                payloads = self._fetch([locations[i] for i in batch])
            except ProviderError as exc:
                logger.warning("Open-Meteo batch of %d locations failed: %s", len(batch), exc.message)
                errors.append(exc.message)
                results.update({i: None for i in batch})
                continue
            for i, payload in zip(batch, payloads, strict=True):
                try:
                    series = parse_location(payload)
                except (InvalidForecast, ValueError, TypeError) as exc:
                    logger.warning("Discarding invalid Open-Meteo data for %s: %s", locations[i], exc)
                    results[i] = None
                    continue
                self.cache.set(cache_key(locations[i]), series, CACHE_TTL_SECONDS)
                results[i] = series

        return ForecastBatchResult(series=[results[i] for i in range(len(locations))], errors=errors)

    def _fetch(self, batch: Sequence[LatLng]) -> list[dict[str, Any]]:
        params = {
            "latitude": ",".join(f"{p.lat:.2f}" for p in batch),
            "longitude": ",".join(f"{p.lon:.2f}" for p in batch),
            "hourly": ",".join(HOURLY_VARIABLES),
            "wind_speed_unit": "mph",
            "precipitation_unit": "inch",
            "timezone": "UTC",
            "forecast_days": FORECAST_DAYS,
        }
        data = self.http.request_json(
            "GET", self.url, service="weather", unavailable_error=WeatherUnavailable, params=params
        )
        payloads = data if isinstance(data, list) else [data]
        if len(payloads) != len(batch) or not all(isinstance(p, dict) for p in payloads):
            raise WeatherUnavailable("The weather service returned an unexpected number of locations.")
        return payloads
