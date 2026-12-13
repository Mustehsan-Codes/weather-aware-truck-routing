"""End-to-end planner runs on real recorded Valhalla responses.

Routing comes from recorded responses for three real city pairs. Weather is a
deterministic synthetic field (the recorded routes are real; the weather is
labelled test data), so the expected metrics can be recomputed independently.
"""

import itertools
import math
from datetime import datetime, timedelta

import pytest
import responses

from tests.conftest import load_fixture
from tests.fakes import DEPARTURE, FakeWeather
from trips.api.presenters import present_plan
from trips.domain.geo import cumulative_distances
from trips.domain.types import LatLng
from trips.domain.weather import HourlyValues
from trips.providers.rate_limit import WeatherCallBudget
from trips.providers.routing.valhalla import ValhallaRoutingProvider
from trips.services.trip_planner import PlanRequest, TripPlanner

URL = "https://valhalla.test/route"
PAIRS = {
    "dallas_houston": (LatLng(32.7767, -96.7970), LatLng(29.7604, -95.3698), 1),
    "chicago_denver": (LatLng(41.8781, -87.6298), LatLng(39.7392, -104.9903), 2),
    "losangeles_sanfrancisco": (LatLng(34.0522, -118.2437), LatLng(37.7749, -122.4194), 3),
}
RISK_VALUE = {"low": 0, "moderate": 1, "high": 2, "severe": 3, "no_travel": 4}


def miles_at(checkpoints, level):
    return sum(c["represented_miles"] for c in checkpoints if c["final_risk"] == level)


def synthetic_weather(cell: LatLng, hour: datetime) -> HourlyValues:
    phase = cell.lat * 3.1 + cell.lon * 1.7 + hour.hour / 4
    return HourlyValues(
        wind_mph=30 + 22 * math.sin(phase),
        rain_in=max(0.0, 0.3 * math.sin(phase * 2)),
        showers_in=0.05,
        snowfall_in=max(0.0, 1.5 * math.cos(phase)),
    )


@pytest.fixture
def run_plan(http_client, no_wait_limiter):
    def run(pair: str, interval: float = 25.0, payload: float = 42_000.0):
        origin, destination, _ = PAIRS[pair]
        recorded = load_fixture(f"valhalla_{pair}.json")
        with responses.RequestsMock() as mock:
            mock.post(URL, json=recorded)  # detour requests get the same real trip back
            routing = ValhallaRoutingProvider(http_client, URL, no_wait_limiter)
            planner = TripPlanner(routing, FakeWeather(synthetic_weather), WeatherCallBudget(450, 8000))
            request = PlanRequest(origin, "Origin", destination, "Destination", DEPARTURE, payload, interval)
            return planner.plan(request)

    return run


@pytest.mark.parametrize("pair", list(PAIRS))
def test_provider_routes_are_kept_and_duplicates_never_invented(run_plan, pair):
    plan = run_plan(pair)
    expected = PAIRS[pair][2]
    assert len(plan.routes) == expected
    assert all(r.source == "provider" for r in plan.routes)
    if expected < 3:
        assert any(n.code == "limited_alternatives" for n in plan.notices)


@pytest.mark.parametrize("pair", list(PAIRS))
@pytest.mark.parametrize("interval", [10.0, 25.0, 50.0])
def test_checkpoints_spacing_etas_and_represented_miles(run_plan, pair, interval):
    for route in run_plan(pair, interval).routes:
        distances = [c.position.distance_miles for c in route.checkpoints]
        gaps = [b - a for a, b in itertools.pairwise(distances)]
        assert all(g == pytest.approx(interval) for g in gaps[:-1])
        assert 0 < gaps[-1] <= interval + 0.5
        # Miles follow the engine's reported length, not the measured shape length.
        length = route.provider_route.distance_miles
        assert cumulative_distances(route.provider_route.points)[-1] != pytest.approx(length, rel=1e-6)
        assert distances[-1] == pytest.approx(length)
        assert sum(c.position.represented_miles for c in route.checkpoints) == pytest.approx(length)
        etas = [c.eta for c in route.checkpoints]
        assert etas == sorted(etas) and etas[0] == DEPARTURE
        arrival = DEPARTURE + timedelta(seconds=route.provider_route.duration_seconds)
        assert abs((etas[-1] - arrival).total_seconds()) < 1  # maneuver times sum to the total
        assert route.eta_method == "maneuver"


@pytest.mark.parametrize("pair", list(PAIRS))
def test_presented_metrics_match_an_independent_recomputation(run_plan, pair):
    body = present_plan(run_plan(pair))
    for route in body["routes"]:
        cps = route["checkpoints"]
        known = [c for c in cps if c["final_risk"] != "unknown"]
        known_miles = sum(c["represented_miles"] for c in known)
        average = sum(c["represented_miles"] * RISK_VALUE[c["final_risk"]] for c in known) / known_miles
        metrics = route["metrics"]
        assert metrics["severe_miles"] == pytest.approx(miles_at(cps, "severe"), abs=0.2)
        assert metrics["high_miles"] == pytest.approx(miles_at(cps, "high"), abs=0.2)
        assert metrics["no_travel_miles"] == pytest.approx(miles_at(cps, "no_travel"), abs=0.2)
        assert metrics["average_risk"] == pytest.approx(average, abs=0.01)
        for c in cps:
            weather = c["weather"]
            assert c["final_risk"] == max(
                (c["wind_risk"], c["rain_risk"], c["snow_risk"], c["load_adjusted_wind_risk"]),
                key=RISK_VALUE.__getitem__,
            )
            assert weather is not None and weather["wind_mph"] >= 0
    ranking_ids = {e["route_id"] for e in body["recommendation"]["ranking"]}
    assert ranking_ids == {r["id"] for r in body["routes"]}


def test_presented_geometry_is_simplified_but_keeps_endpoints(run_plan):
    plan = run_plan("chicago_denver")
    body = present_plan(plan)
    for route, presented in zip(plan.routes, body["routes"], strict=True):
        coords = presented["geometry"]["coordinates"]
        assert len(coords) < len(route.provider_route.points) / 3
        first = route.provider_route.points[0]
        assert coords[0] == [round(first.lon, 5), round(first.lat, 5)]
