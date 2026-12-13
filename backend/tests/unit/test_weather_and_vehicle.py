from datetime import datetime, timedelta, timezone

import pytest

from trips.domain.risk import assess_weather
from trips.domain.types import RiskLevel
from trips.domain.vehicle import gross_vehicle_weight_lb, gross_vehicle_weight_tonnes
from trips.domain.weather import HourlyValues, liquid_rain_in_per_hr, sample_at

T0 = datetime(2026, 12, 14, 12, tzinfo=timezone.utc)
HOUR = timedelta(hours=1)


def values(wind=10.0, rain=0.0, showers=0.0, snow=0.0) -> HourlyValues:
    return HourlyValues(wind_mph=wind, rain_in=rain, showers_in=showers, snowfall_in=snow)


def test_tare_is_added_exactly_once_and_converted_to_tonnes():
    assert gross_vehicle_weight_lb(40_000) == 75_000
    assert gross_vehicle_weight_tonnes(40_000) == 34.02
    assert gross_vehicle_weight_tonnes(30_000) == 29.48


def test_rain_and_showers_are_summed_once():
    assert liquid_rain_in_per_hr(0.06, 0.05) == pytest.approx(0.11)
    result = sample_at({T0: values(rain=0.06, showers=0.05)}, T0)
    assert result.sample is not None
    assert result.sample.rain_in_hr == pytest.approx(0.11)
    assert assess_weather(result.sample, 10_000).rain_risk is RiskLevel.MODERATE


def test_snowfall_never_enters_rain():
    result = sample_at({T0: values(rain=0, showers=0, snow=2.5)}, T0)
    assert result.sample is not None
    assessment = assess_weather(result.sample, 10_000)
    assert result.sample.rain_in_hr == 0
    assert assessment.rain_risk is RiskLevel.LOW
    assert assessment.snow_risk is RiskLevel.SEVERE


def test_rain_and_snow_classified_independently():
    result = sample_at({T0: values(rain=0.2, snow=0.4)}, T0)
    assert result.sample is not None
    assessment = assess_weather(result.sample, 10_000)
    assert assessment.rain_risk is RiskLevel.MODERATE
    assert assessment.snow_risk is RiskLevel.LOW


def test_wind_is_interpolated_and_precipitation_uses_the_hour_ending_after_eta():
    series = {T0: values(wind=10, rain=0.9), T0 + HOUR: values(wind=20, rain=0.3)}
    result = sample_at(series, T0 + timedelta(minutes=30))
    assert result.sample is not None
    assert result.sample.wind_mph == pytest.approx(15)
    assert result.sample.rain_in_hr == pytest.approx(0.3)
    assert result.sample.forecast_time == T0 + HOUR


def test_missing_hour_is_unknown_with_reason():
    result = sample_at({T0: values()}, T0 + timedelta(minutes=10))
    assert result.sample is None
    assert result.missing_reason and "Forecast unavailable" in result.missing_reason


def test_null_value_is_unknown():
    result = sample_at({T0: HourlyValues(None, 0.0, 0.0, 0.0)}, T0)
    assert result.sample is None


def test_missing_location_is_unknown():
    assert sample_at(None, T0).sample is None
