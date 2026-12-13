"""Simultaneous POST /api/trips/plan/ requests against the real limiters."""

import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

import pytest
from django.core.cache import cache
from django.utils import timezone
from rest_framework.test import APIClient

from tests.fakes import FakeRouting, FakeWeather, make_route
from trips.api import providers
from trips.api.serializers import PlanRequestSerializer
from trips.domain.types import LatLng
from trips.providers.rate_limit import SlotRateLimiter, WeatherCallBudget
from trips.services.trip_planner import WEIGHTED_CALLS_PER_LOCATION, TripPlanner

DALLAS, HOUSTON = LatLng(32.7767, -96.7970), LatLng(29.7604, -95.3698)
ROUTES = [make_route(DALLAS, HOUSTON), make_route(DALLAS, LatLng(31.3, -97.6), HOUSTON)]
ROUTES.append(make_route(DALLAS, LatLng(31.6, -95.0), HOUSTON))
REQUESTS = 6
TIMER_TOLERANCE = 0.02


@pytest.fixture(autouse=True)
def _clear_cache():
    cache.clear()


def body():
    return {
        "origin": {"label": "Dallas", "lat": DALLAS.lat, "lon": DALLAS.lon},
        "destination": {"label": "Houston", "lat": HOUSTON.lat, "lon": HOUSTON.lon},
        "departure_time": (timezone.now() + timedelta(hours=1)).isoformat(),
        "payload_weight_lb": 30_000,
        "checkpoint_interval_miles": 25,
    }


def fire_simultaneously(count):
    barrier = threading.Barrier(count)

    def post(_):
        client = APIClient()
        barrier.wait()
        response = client.post("/api/trips/plan/", body(), format="json")
        return response.status_code, response.json()

    with ThreadPoolExecutor(count) as pool:
        return list(pool.map(post, range(count)))


def weather():
    return FakeWeather(start=timezone.now().replace(minute=0, second=0, microsecond=0) - timedelta(hours=2))


def cells_per_plan():
    plan = TripPlanner(FakeRouting(ROUTES), weather(), WeatherCallBudget(10_000, 100_000)).plan
    serializer = PlanRequestSerializer(data=body())
    serializer.is_valid(raise_exception=True)
    return len(plan(serializer.to_plan_request()).heatmap.points)


def test_routing_calls_never_overlap_and_excess_requests_are_refused(monkeypatch):
    interval, max_wait = 0.2, 0.3
    limiter = SlotRateLimiter(interval, max_wait)
    call_times: list[float] = []
    lock = threading.Lock()

    def record():
        limiter.acquire()
        with lock:
            call_times.append(time.monotonic())

    planner = TripPlanner(FakeRouting(ROUTES, on_call=record), weather(), WeatherCallBudget(10_000, 100_000))
    monkeypatch.setattr(providers, "get_trip_planner", lambda: planner)

    results = fire_simultaneously(REQUESTS)

    statuses = sorted(status for status, _ in results)
    assert set(statuses) <= {200, 503}
    assert 200 in statuses and 503 in statuses  # bounded wait: no unbounded queue
    assert all(b["error"]["code"] == "server_busy" for s, b in results if s == 503)
    # Each call starts no earlier than its reserved slot. The tolerance covers
    # OS timer resolution (~16 ms on Windows); production spacing is 1.1 s
    # against a 1 request/second policy.
    call_times.sort()
    offsets = [t - call_times[0] for t in call_times]
    assert all(offset >= k * interval - TIMER_TOLERANCE for k, offset in enumerate(offsets)), offsets
    assert len(call_times) == statuses.count(200)


def test_weather_budget_is_never_exceeded_under_concurrency(monkeypatch):
    cost = cells_per_plan() * WEIGHTED_CALLS_PER_LOCATION
    budget = WeatherCallBudget(per_minute=int(cost * 2.5), per_day=100_000)
    fake_weather = weather()
    planner = TripPlanner(FakeRouting(ROUTES), fake_weather, budget)
    monkeypatch.setattr(providers, "get_trip_planner", lambda: planner)

    results = fire_simultaneously(REQUESTS)

    statuses = [status for status, _ in results]
    assert statuses.count(200) == 2
    assert statuses.count(429) == REQUESTS - 2
    assert all(b["error"]["code"] == "weather_budget_exhausted" for s, b in results if s == 429)
    assert len(fake_weather.requested) == 2  # refused plans made no weather calls
    assert budget.used_this_minute == pytest.approx(2 * cost)
    assert budget.used_this_minute <= budget.per_minute
