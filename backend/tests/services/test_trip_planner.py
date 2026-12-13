from dataclasses import replace
from datetime import datetime, timedelta

import pytest

from tests.fakes import DEPARTURE, FakeRouting, FakeWeather, make_route
from trips.domain.geo import destination_point
from trips.domain.recommendation import RecommendationStatus
from trips.domain.types import AnalysisStatus, LatLng, RiskLevel
from trips.domain.weather import HourlyValues
from trips.errors import NoRouteFound, TooManyCheckpoints, WeatherBudgetExhausted
from trips.providers.rate_limit import WeatherCallBudget
from trips.services.trip_planner import HEATMAP_HOURS, PlanRequest, TripPlanner
from trips.services.weather_grid import snap_to_grid

START = LatLng(30.0, -95.0)
END = destination_point(START, 0, 300)  # 300 mi due north, 5 h at 60 mph


def request(interval=25.0, payload=20_000.0, destination=END):
    return PlanRequest(START, "Start", destination, "End", DEPARTURE, payload, interval)


def planner(routing, weather, budget=None):
    return TripPlanner(routing, weather, budget or WeatherCallBudget(450, 8000), clock=lambda: DEPARTURE)


def single_route_planner(weather, route=None, budget=None):
    return planner(FakeRouting([route or make_route(START, END)]), weather, budget)


def wind(mph):
    return HourlyValues(wind_mph=mph, rain_in=0.0, showers_in=0.0, snowfall_in=0.0)


def test_calm_trip_is_fully_assessed_and_recommended():
    plan = single_route_planner(FakeWeather()).plan(request())
    route = plan.routes[0]
    assert route.status is AnalysisStatus.COMPLETE
    assert plan.recommendation.status is RecommendationStatus.RECOMMENDED
    assert plan.recommendation.route_id == "route-a"
    assert route.metrics.total_miles == pytest.approx(route.provider_route.distance_miles, rel=1e-6)
    assert [c.position.distance_miles for c in route.checkpoints][:3] == pytest.approx([0, 25, 50])
    assert plan.gross_vehicle_weight_lb == 55_000
    assert plan.gross_vehicle_weight_t == 24.95


def test_checkpoint_miles_use_the_reported_route_length():
    measured = make_route(START, END)
    reported = replace(measured, distance_miles=measured.distance_miles * 1.004)
    route = single_route_planner(FakeWeather(), route=reported).plan(request()).routes[0]
    last = route.checkpoints[-1]
    assert last.position.distance_miles == pytest.approx(reported.distance_miles)
    assert sum(c.position.represented_miles for c in route.checkpoints) == pytest.approx(reported.distance_miles)
    assert last.position.point.lat == pytest.approx(END.lat, abs=1e-6)
    assert last.eta == DEPARTURE + timedelta(seconds=reported.duration_seconds)


def test_etas_increase_and_weather_is_taken_at_each_arrival_time():
    storm_from = DEPARTURE + timedelta(hours=3)
    weather = FakeWeather(lambda _cell, hour: wind(60 if hour >= storm_from else 10))
    route = single_route_planner(weather).plan(request()).routes[0]
    etas = [c.eta for c in route.checkpoints]
    assert etas == sorted(etas)
    early = [c for c in route.checkpoints if c.eta <= storm_from - timedelta(hours=1)]
    assert len(early) >= 4
    assert all(c.assessment is not None and c.assessment.final_risk is RiskLevel.LOW for c in early)
    assert route.checkpoints[-1].assessment.final_risk is RiskLevel.NO_TRAVEL
    assert route.status is AnalysisStatus.BLOCKED


def test_load_rule_uses_payload_weight():
    weather = FakeWeather(lambda _cell, _hour: wind(48))
    heavy = single_route_planner(weather).plan(request(payload=30_001)).routes[0]
    light = single_route_planner(weather).plan(request(payload=30_000)).routes[0]
    assert heavy.status is AnalysisStatus.BLOCKED
    assert light.status is AnalysisStatus.COMPLETE
    assert light.metrics.severe_miles == pytest.approx(light.metrics.total_miles)


def test_only_blocked_route_gives_no_safe_route():
    plan = single_route_planner(FakeWeather(lambda _c, _h: wind(70))).plan(request())
    assert plan.recommendation.status is RecommendationStatus.NO_SAFE_ROUTE
    assert plan.recommendation.route_id is None


def test_blocked_route_is_never_recommended_over_a_safe_detour():
    detour = make_route(START, LatLng(31.9, -94.3), END)
    stormy_lon = -95.0

    def values(cell: LatLng, _hour: datetime) -> HourlyValues:
        return wind(60 if abs(cell.lon - stormy_lon) < 0.05 and 31.0 < cell.lat < 33.0 else 10)

    plan = planner(FakeRouting([make_route(START, END)], detours=[detour]), FakeWeather(values)).plan(request())
    statuses = {r.route_id: r.status for r in plan.routes}
    assert statuses["route-a"] is AnalysisStatus.BLOCKED
    assert statuses["route-b"] is AnalysisStatus.COMPLETE
    assert plan.recommendation.route_id == "route-b"


def failing_south_of(lat):
    return FakeWeather(fails=lambda cell: cell.lat < lat)


def test_small_weather_gap_makes_a_partial_route_and_a_provisional_pick():
    plan = single_route_planner(failing_south_of(30.6)).plan(request())  # ~15 % of the route
    route = plan.routes[0]
    assert 0 < route.metrics.unknown_share <= 0.25
    assert route.status is AnalysisStatus.PARTIAL
    assert plan.recommendation.status is RecommendationStatus.PROVISIONAL
    assert any(n.code == "weather_unavailable" for n in plan.notices)
    unknown = [c for c in route.checkpoints if c.assessment is None]
    assert unknown and all(c.weather is None and c.missing_reason for c in unknown)


def test_large_weather_gap_makes_the_route_insufficient():
    plan = single_route_planner(failing_south_of(31.5)).plan(request())  # ~35 % of the route
    assert plan.routes[0].metrics.unknown_share > 0.25
    assert plan.routes[0].status is AnalysisStatus.INSUFFICIENT
    assert plan.recommendation.status is RecommendationStatus.INSUFFICIENT_DATA


def test_total_weather_failure_is_insufficient_never_safe():
    plan = single_route_planner(FakeWeather(fails=lambda _cell: True)).plan(request())
    route = plan.routes[0]
    assert route.status is AnalysisStatus.INSUFFICIENT
    assert route.metrics.average_risk is None
    assert plan.recommendation.status is RecommendationStatus.INSUFFICIENT_DATA
    assert all(v is None for row in plan.heatmap.wind_mph for v in row)


def test_unknown_stretch_with_no_travel_elsewhere_is_blocked():
    weather = FakeWeather(lambda _c, _h: wind(70), fails=lambda cell: cell.lat < 31.5)
    assert single_route_planner(weather).plan(request()).routes[0].status is AnalysisStatus.BLOCKED


def test_too_many_checkpoints_is_refused_before_any_weather_call():
    far = destination_point(START, 0, 1400)
    detours = [make_route(START, LatLng(36.0, -99.0), far), make_route(START, LatLng(36.0, -91.0), far)]
    weather = FakeWeather()
    budget = WeatherCallBudget(450, 8000)
    routing = FakeRouting([make_route(START, far)], detours=detours)
    with pytest.raises(TooManyCheckpoints, match="limit 300"):
        planner(routing, weather, budget).plan(request(interval=10, destination=far))
    assert weather.requested == []
    assert budget.used_this_minute == 0


def test_exhausted_budget_is_refused_before_any_weather_call():
    weather = FakeWeather()
    budget = WeatherCallBudget(per_minute=5, per_day=8000)
    with pytest.raises(WeatherBudgetExhausted):
        single_route_planner(weather, budget=budget).plan(request())
    assert weather.requested == []


def test_no_route_propagates():
    with pytest.raises(NoRouteFound):
        planner(FakeRouting([]), FakeWeather()).plan(request())


def test_heatmap_covers_checkpoint_and_corridor_cells_for_48_hours():
    weather = FakeWeather(fails=lambda cell: cell.lon > -94.8)
    plan = single_route_planner(weather).plan(request())
    heatmap = plan.heatmap
    assert len(heatmap.hours) == HEATMAP_HOURS + 1
    assert heatmap.hours[0] == DEPARTURE
    checkpoint_cells = {snap_to_grid(c.position.point) for c in plan.routes[0].checkpoints}
    assert checkpoint_cells < set(heatmap.points)
    assert len(heatmap.points) == len(heatmap.wind_mph) == len(heatmap.rain_in_hr) == len(heatmap.snow_in_hr)
    for point, row in zip(heatmap.points, heatmap.wind_mph, strict=True):
        assert len(row) == HEATMAP_HOURS + 1
        assert all(v is None for v in row) == (point.lon > -94.8)
    assert weather.requested == [heatmap.points]  # one batch, every cell exactly once


def test_weather_cost_is_reserved_at_the_weighted_rate():
    budget = WeatherCallBudget(450, 8000)
    plan = single_route_planner(FakeWeather(), budget=budget).plan(request())
    assert budget.used_this_minute == pytest.approx(len(plan.heatmap.points) * 1.15)
