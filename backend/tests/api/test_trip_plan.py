from datetime import timedelta

import pytest
from django.core.cache import cache
from django.utils import timezone
from rest_framework.test import APIClient
from rest_framework.throttling import ScopedRateThrottle

from tests.fakes import FakeRouting, FakeWeather, make_route
from trips.api import providers
from trips.domain.types import LatLng
from trips.errors import NoRouteFound, RoutingUnavailable, ServerBusy, TooManyCheckpoints, WeatherBudgetExhausted
from trips.providers.geocoding.photon import Place
from trips.providers.rate_limit import WeatherCallBudget
from trips.services.trip_planner import TripPlanner

PLAN_URL = "/api/trips/plan/"
DALLAS = {"label": "Dallas, TX", "lat": 32.7767, "lon": -96.7970}
HOUSTON = {"label": "Houston, TX", "lat": 29.7604, "lon": -95.3698}


@pytest.fixture(autouse=True)
def _clear_throttle_history():
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def client() -> APIClient:
    return APIClient()


def payload(**overrides):
    body = {
        "origin": DALLAS,
        "destination": HOUSTON,
        "departure_time": (timezone.now() + timedelta(hours=2)).isoformat(),
        "payload_weight_lb": 38_000,
        "checkpoint_interval_miles": 25,
    }
    body.update(overrides)
    return body


@pytest.fixture
def fake_planner(monkeypatch):
    route = make_route(LatLng(DALLAS["lat"], DALLAS["lon"]), LatLng(HOUSTON["lat"], HOUSTON["lon"]))
    weather = FakeWeather(start=timezone.now().replace(minute=0, second=0, microsecond=0) - timedelta(hours=2))
    planner = TripPlanner(FakeRouting([route]), weather, WeatherCallBudget(450, 8000))
    monkeypatch.setattr(providers, "get_trip_planner", lambda: planner)
    return planner


class RaisingPlanner:
    def __init__(self, error: Exception) -> None:
        self.error = error

    def plan(self, _request):
        raise self.error


def test_plan_returns_the_documented_shape(client, fake_planner):
    response = client.post(PLAN_URL, payload(), format="json")
    assert response.status_code == 200, response.json()
    body = response.json()
    assert set(body) == {
        "generated_at",
        "input",
        "assumptions",
        "notices",
        "routes",
        "recommendation",
        "heatmap",
    }
    assert body["assumptions"] == {
        "tare_weight_lb": 35_000,
        "gross_vehicle_weight_lb": 73_000,
        "gross_vehicle_weight_t": 33.11,
    }
    route = body["routes"][0]
    assert route["id"] == "route-a"
    assert route["analysis_status"] == "complete"
    assert route["geometry"]["type"] == "LineString"
    assert route["checkpoints"][0]["final_risk"] == "low"
    assert route["checkpoints"][0]["eta"].endswith("Z")
    assert body["recommendation"]["status"] == "recommended"
    assert len(body["heatmap"]["hours"]) == 49
    assert len(body["heatmap"]["points"]) == len(body["heatmap"]["series"]["wind_mph"])
    assert body["notices"][0]["code"] == "limited_alternatives"


def test_unknown_weather_is_presented_as_unknown(client, monkeypatch):
    route = make_route(LatLng(DALLAS["lat"], DALLAS["lon"]), LatLng(HOUSTON["lat"], HOUSTON["lon"]))
    planner = TripPlanner(FakeRouting([route]), FakeWeather(fails=lambda _c: True), WeatherCallBudget(450, 8000))
    monkeypatch.setattr(providers, "get_trip_planner", lambda: planner)
    body = client.post(PLAN_URL, payload(), format="json").json()
    checkpoint = body["routes"][0]["checkpoints"][0]
    assert checkpoint["weather"] is None
    assert checkpoint["final_risk"] == "unknown"
    assert checkpoint["reasons"] == ["Weather service data unavailable for this location"]
    assert body["routes"][0]["analysis_status"] == "insufficient"
    assert body["routes"][0]["metrics"]["average_risk"] is None
    assert body["recommendation"] == {**body["recommendation"], "status": "insufficient_data", "route_id": None}
    assert all(v is None for row in body["heatmap"]["series"]["wind_mph"] for v in row)


@pytest.mark.parametrize(
    ("overrides", "field"),
    [
        ({"origin": {**DALLAS, "lat": 91}}, "origin"),
        ({"destination": {**HOUSTON, "lon": -181}}, "destination"),
        ({"destination": {**DALLAS, "label": "Same"}}, "destination"),
        ({"destination": {"label": "Anchorage", "lat": 61.2181, "lon": -149.9003}}, "destination"),
        ({"payload_weight_lb": 0}, "payload_weight_lb"),
        ({"payload_weight_lb": 80_001}, "payload_weight_lb"),
        ({"payload_weight_lb": "heavy"}, "payload_weight_lb"),
        ({"checkpoint_interval_miles": 15}, "checkpoint_interval_miles"),
        ({"departure_time": "2026-12-14T08:00:00"}, "departure_time"),
        ({"departure_time": "tomorrow morning"}, "departure_time"),
        ({"departure_time": "2026-13-45T08:00:00Z"}, "departure_time"),
        ({"departure_time": (timezone.now() - timedelta(hours=2)).isoformat()}, "departure_time"),
        ({"departure_time": (timezone.now() + timedelta(days=8)).isoformat()}, "departure_time"),
        ({"origin": None}, "origin"),
    ],
)
def test_invalid_input_is_rejected_with_field_details(client, fake_planner, overrides, field):
    response = client.post(PLAN_URL, payload(**overrides), format="json")
    assert response.status_code == 400
    error = response.json()["error"]
    assert error["code"] == "invalid_input"
    assert field in error["details"]


def test_missing_fields_are_reported(client, fake_planner):
    response = client.post(PLAN_URL, {}, format="json")
    assert response.status_code == 400
    assert set(response.json()["error"]["details"]) >= {"origin", "destination", "departure_time"}


@pytest.mark.parametrize(
    ("error", "status", "code"),
    [
        (NoRouteFound("No drivable truck route."), 422, "no_route_found"),
        (TooManyCheckpoints("This trip needs 412 weather samples."), 422, "too_many_checkpoints"),
        (WeatherBudgetExhausted("Busy", retry_after_seconds=17), 429, "weather_budget_exhausted"),
        (ServerBusy("Routing queue full", retry_after_seconds=5), 503, "server_busy"),
        (RoutingUnavailable("Routing down"), 503, "routing_unavailable"),
    ],
)
def test_domain_errors_map_to_status_codes(client, monkeypatch, error, status, code):
    monkeypatch.setattr(providers, "get_trip_planner", lambda: RaisingPlanner(error))
    response = client.post(PLAN_URL, payload(), format="json")
    assert response.status_code == status
    assert response.json()["error"]["code"] == code
    assert response.json()["error"]["message"] == error.message
    if error.retry_after_seconds:
        assert response["Retry-After"] == str(error.retry_after_seconds)


def test_unexpected_errors_never_leak_details(client, monkeypatch):
    monkeypatch.setattr(providers, "get_trip_planner", lambda: RaisingPlanner(RuntimeError("db password=hunter2")))
    response = client.post(PLAN_URL, payload(), format="json")
    assert response.status_code == 500
    assert response.json() == {"error": {"code": "internal_error", "message": "Something went wrong on our side."}}


def test_oversized_body_is_rejected(client, fake_planner):
    response = client.post(PLAN_URL, payload(origin={**DALLAS, "label": "x" * 20_000}), format="json")
    assert response.status_code == 413
    assert response.json()["error"]["code"] == "payload_too_large"


def test_only_post_is_allowed(client):
    assert client.get(PLAN_URL).status_code == 405


def test_plan_requests_are_throttled_per_client(client, fake_planner, monkeypatch):
    monkeypatch.setattr(ScopedRateThrottle, "THROTTLE_RATES", {"plan": "2/min", "geocode": "60/min"})
    statuses = [client.post(PLAN_URL, payload(), format="json").status_code for _ in range(3)]
    assert statuses == [200, 200, 429]


class FakeGeocoder:
    def __init__(self) -> None:
        self.queries: list[str] = []

    def search(self, query: str) -> list[Place]:
        self.queries.append(query)
        return [Place("Dallas, Texas, United States", 32.7767, -96.797)]


def test_geocode_proxies_place_search(client, monkeypatch):
    geocoder = FakeGeocoder()
    monkeypatch.setattr(providers, "get_geocoder", lambda: geocoder)
    response = client.get("/api/geocode/", {"q": "  Dallas "})
    assert response.status_code == 200
    assert response.json() == {"results": [{"label": "Dallas, Texas, United States", "lat": 32.7767, "lon": -96.797}]}
    assert geocoder.queries == ["Dallas"]


@pytest.mark.parametrize("query", [{}, {"q": "ab"}, {"q": "x" * 121}])
def test_geocode_validates_query(client, monkeypatch, query):
    monkeypatch.setattr(providers, "get_geocoder", FakeGeocoder)
    response = client.get("/api/geocode/", query)
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "invalid_input"


def test_real_provider_wiring_is_a_shared_singleton():
    providers.get_trip_planner.cache_clear()
    first, second = providers.get_trip_planner(), providers.get_trip_planner()
    assert first is second
    assert providers.get_geocoder() is providers.get_geocoder()
