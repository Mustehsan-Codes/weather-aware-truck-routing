import copy
from datetime import timedelta
from urllib.parse import parse_qs, urlsplit

import pytest
import requests
import responses

from tests.conftest import load_fixture
from trips.domain.types import LatLng
from trips.providers.weather.open_meteo import FORECAST_DAYS, InvalidForecast, OpenMeteoWeatherProvider, parse_location

URL = "https://weather.test/v1/forecast"
A, B = LatLng(32.8, -96.8), LatLng(31.5, -96.2)


@pytest.fixture
def provider(http_client, dict_cache):
    return OpenMeteoWeatherProvider(http_client, URL, dict_cache)


def recorded() -> list[dict]:
    return copy.deepcopy(load_fixture("open_meteo_two_locations.json"))


@responses.activate
def test_requests_full_horizon_in_expected_units_without_combined_precipitation(provider):
    responses.get(URL, json=recorded())
    provider.hourly_forecasts([A, B])
    query = parse_qs(urlsplit(responses.calls[0].request.url).query)
    assert query["forecast_days"] == [str(FORECAST_DAYS)] == ["16"]
    assert query["wind_speed_unit"] == ["mph"]
    assert query["precipitation_unit"] == ["inch"]
    assert query["timezone"] == ["UTC"]
    assert query["hourly"] == ["wind_speed_10m,rain,showers,snowfall"]  # no "precipitation" (would include snow)
    assert query["latitude"] == ["32.80,31.50"]


@responses.activate
def test_parses_recorded_multi_location_response(provider):
    responses.get(URL, json=recorded())
    result = provider.hourly_forecasts([A, B])
    assert result.errors == []
    assert all(series is not None and len(series) == 384 for series in result.series)


@responses.activate
def test_results_are_cached_per_location(provider):
    responses.get(URL, json=recorded())
    provider.hourly_forecasts([A, B])
    assert provider.uncached_count([A, B]) == 0
    provider.hourly_forecasts([A, B])
    assert len(responses.calls) == 1


def test_truncated_response_only_has_returned_hours():
    payload = recorded()[0]
    for key in ("time", "wind_speed_10m", "rain", "showers", "snowfall"):
        payload["hourly"][key] = payload["hourly"][key][:24]
    series = parse_location(payload)
    assert len(series) == 24
    last = max(series)
    assert last + timedelta(hours=1) not in series


def test_gap_in_timestamps_leaves_that_hour_missing():
    payload = recorded()[0]
    for key in ("time", "wind_speed_10m", "rain", "showers", "snowfall"):
        del payload["hourly"][key][5]
    series = parse_location(payload)
    hours = sorted(series)
    assert hours[5] - hours[4] == timedelta(hours=2)


def test_null_values_become_missing():
    payload = recorded()[0]
    payload["hourly"]["rain"][0] = None
    series = parse_location(payload)
    assert series[min(series)].rain_in is None


@pytest.mark.parametrize(
    "corrupt",
    [
        lambda p: p.update(utc_offset_seconds=3600),
        lambda p: p["hourly_units"].update(wind_speed_10m="km/h"),
        lambda p: p["hourly_units"].update(snowfall="cm"),
        lambda p: p["hourly"]["rain"].pop(),
        lambda p: p["hourly"]["time"].reverse(),
        lambda p: p["hourly"]["time"].__setitem__(0, p["hourly"]["time"][0][:-2] + "30"),
    ],
)
def test_structurally_invalid_location_is_rejected(corrupt):
    payload = recorded()[0]
    corrupt(payload)
    with pytest.raises(InvalidForecast):
        parse_location(payload)


@responses.activate
def test_invalid_location_does_not_poison_the_others(provider):
    data = recorded()
    data[1]["hourly_units"]["wind_speed_10m"] = "km/h"
    responses.get(URL, json=data)
    result = provider.hourly_forecasts([A, B])
    assert result.series[0] is not None
    assert result.series[1] is None


@responses.activate
def test_failed_batch_yields_missing_series_and_an_error(provider):
    responses.get(URL, body=requests.ConnectionError("down"))
    result = provider.hourly_forecasts([A, B])
    assert result.series == [None, None]
    assert result.errors


@responses.activate
def test_wrong_location_count_is_rejected(provider):
    responses.get(URL, json=recorded()[:1])
    result = provider.hourly_forecasts([A, B])
    assert result.series == [None, None]
