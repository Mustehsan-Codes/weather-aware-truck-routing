"""Turning hourly forecast values into a weather sample at an exact time.

Forecast conventions (Open-Meteo hourly data):
- wind speed is an instantaneous value at the top of each hour;
- rain, showers and snowfall are totals for the hour *ending* at the
  timestamp, so the value stamped 14:00 is the intensity from 13:00 to 14:00.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import datetime, timedelta

from trips.domain.types import WeatherSample

ONE_HOUR = timedelta(hours=1)


@dataclass(frozen=True, slots=True)
class HourlyValues:
    wind_mph: float | None
    rain_in: float | None
    showers_in: float | None
    snowfall_in: float | None


HourlySeries = dict[datetime, HourlyValues]


def liquid_rain_in_per_hr(rain_in: float, showers_in: float) -> float:
    """Rain intensity for the risk rules: large-scale rain plus convective showers.

    Snowfall is deliberately excluded; it has its own risk rule.
    """
    return rain_in + showers_in


def floor_hour(moment: datetime) -> datetime:
    return moment.replace(minute=0, second=0, microsecond=0)


def ceil_hour(moment: datetime) -> datetime:
    floored = floor_hour(moment)
    return floored if floored == moment else floored + ONE_HOUR


@dataclass(frozen=True, slots=True)
class SampleResult:
    sample: WeatherSample | None
    missing_reason: str | None = None


def sample_at(series: HourlySeries | None, moment: datetime) -> SampleResult:
    """Weather at `moment`, or the reason it can't be determined. Never guesses."""
    if series is None:
        return SampleResult(None, "Weather service data unavailable for this location")

    before = floor_hour(moment)
    after = ceil_hour(moment)
    bucket = series.get(after)
    wind_before = series.get(before)
    wind_after = series.get(after)

    if bucket is None or wind_before is None or wind_after is None:
        return SampleResult(None, f"Forecast unavailable for {after:%Y-%m-%d %H:%M} UTC")
    if wind_before.wind_mph is None or wind_after.wind_mph is None:
        return SampleResult(None, f"Wind forecast missing near {after:%Y-%m-%d %H:%M} UTC")
    if bucket.rain_in is None or bucket.showers_in is None or bucket.snowfall_in is None:
        return SampleResult(None, f"Precipitation forecast missing for {after:%Y-%m-%d %H:%M} UTC")

    fraction = (moment - before) / ONE_HOUR
    wind = wind_before.wind_mph + (wind_after.wind_mph - wind_before.wind_mph) * fraction
    rain = liquid_rain_in_per_hr(bucket.rain_in, bucket.showers_in)
    values = (wind, rain, bucket.snowfall_in)
    if not all(math.isfinite(v) and v >= 0 for v in values):
        return SampleResult(None, f"Invalid forecast values for {after:%Y-%m-%d %H:%M} UTC")

    return SampleResult(
        WeatherSample(wind_mph=wind, rain_in_hr=rain, snow_in_hr=bucket.snowfall_in, forecast_time=after)
    )
