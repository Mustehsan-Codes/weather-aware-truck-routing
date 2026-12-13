from datetime import datetime, timezone

import pytest

from trips.domain.risk import apply_load_rules, assess_weather, classify_rain, classify_snow, classify_wind
from trips.domain.types import RiskLevel, WeatherSample
from trips.errors import InvalidWeatherValue

L, M, H, S, X = RiskLevel.LOW, RiskLevel.MODERATE, RiskLevel.HIGH, RiskLevel.SEVERE, RiskLevel.NO_TRAVEL
NOW = datetime(2026, 12, 14, 12, tzinfo=timezone.utc)


def sample(wind=0.0, rain=0.0, snow=0.0) -> WeatherSample:
    return WeatherSample(wind_mph=wind, rain_in_hr=rain, snow_in_hr=snow, forecast_time=NOW)


@pytest.mark.parametrize(
    ("mph", "expected"),
    [
        (0, L),
        (24.99, L),
        (25, M),
        (25.01, M),
        (34.99, M),
        (35, H),
        (44.99, H),
        (45, S),
        (54.99, S),
        (55, X),
        (55.01, X),
        (80, X),
    ],
)
def test_wind_bands(mph, expected):
    assert classify_wind(mph) is expected


@pytest.mark.parametrize(
    ("in_hr", "expected"),
    [
        (0, L),
        (0.0999, L),
        (0.10, M),
        (0.2499, M),
        (0.25, H),
        (0.4999, H),
        (0.50, S),
        (0.99, S),
        (1.00, S),
        (1.0001, X),
        (2.0, X),
    ],
)
def test_rain_bands_use_conservative_shared_boundaries(in_hr, expected):
    assert classify_rain(in_hr) is expected


@pytest.mark.parametrize(
    ("in_hr", "expected"),
    [
        (0, L),
        (0.499, L),
        (0.5, M),
        (0.999, M),
        (1.0, H),
        (1.999, H),
        (2.0, S),
        (2.99, S),
        (3.0, S),
        (3.01, X),
    ],
)
def test_snow_bands_use_conservative_shared_boundaries(in_hr, expected):
    assert classify_snow(in_hr) is expected


@pytest.mark.parametrize(
    ("mph", "payload", "expected", "rule_applied"),
    [
        # >= 55 mph is No Travel for any load
        (55, 1, X, False),
        (60, 10_000, X, False),
        # 45-54 mph: No Travel only when load is strictly over 30,000 lb
        (45, 30_000, S, False),
        (45, 30_001, X, True),
        (54.9, 30_001, X, True),
        (44.9, 30_001, H, False),
        # 35-44 mph: Severe only when load is strictly over 40,000 lb
        (35, 40_000, H, False),
        (35, 40_001, S, True),
        (44.9, 40_001, S, True),
        (34.9, 40_001, M, False),
        # 45-54 mph with a >40,000 lb load is caught by the stricter 30,000 lb rule
        (50, 45_000, X, True),
    ],
)
def test_load_rules(mph, payload, expected, rule_applied):
    level, rule = apply_load_rules(mph, payload)
    assert level is expected
    assert (rule is not None) is rule_applied


def test_final_risk_is_the_worst_factor():
    assessment = assess_weather(sample(wind=10, rain=0.05, snow=2.5), payload_lb=20_000)
    assert assessment.wind_risk is L
    assert assessment.snow_risk is S
    assert assessment.final_risk is S


def test_low_wind_never_hides_rain_no_travel():
    assert assess_weather(sample(wind=5, rain=1.5), payload_lb=1_000).final_risk is X


def test_load_rule_raises_final_risk_and_is_explained():
    assessment = assess_weather(sample(wind=40), payload_lb=45_000)
    assert assessment.wind_risk is H
    assert assessment.load_adjusted_wind_risk is S
    assert assessment.final_risk is S
    assert any("40,000" in reason for reason in assessment.reasons)


@pytest.mark.parametrize("bad", [-0.1, float("nan"), float("inf")])
def test_invalid_measurements_are_rejected(bad):
    with pytest.raises(InvalidWeatherValue):
        sample(wind=bad)
    with pytest.raises(InvalidWeatherValue):
        sample(rain=bad)
    with pytest.raises(InvalidWeatherValue):
        sample(snow=bad)
