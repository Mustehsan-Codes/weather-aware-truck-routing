"""Wires the real providers once per process (shared limiters, budget and HTTP pools)."""

from __future__ import annotations

from functools import lru_cache

from django.conf import settings
from django.core.cache import cache

from trips.providers.geocoding.photon import PhotonGeocoder
from trips.providers.http import HttpClient
from trips.providers.rate_limit import SlotRateLimiter, WeatherCallBudget
from trips.providers.routing.valhalla import ValhallaRoutingProvider
from trips.providers.weather.open_meteo import OpenMeteoWeatherProvider
from trips.services.trip_planner import TripPlanner

VALHALLA_MIN_INTERVAL_SECONDS = 1.1  # FOSSGIS policy: at most 1 request/second
VALHALLA_MAX_WAIT_SECONDS = 20.0
PHOTON_MIN_INTERVAL_SECONDS = 0.3
PHOTON_MAX_WAIT_SECONDS = 5.0
WEATHER_CALLS_PER_MINUTE = 450  # provider allows 600/min
WEATHER_CALLS_PER_DAY = 8_000  # provider allows 10,000/day


@lru_cache(maxsize=1)
def _http() -> HttpClient:
    return HttpClient(settings.OUTBOUND_USER_AGENT)


@lru_cache(maxsize=1)
def get_trip_planner() -> TripPlanner:
    routing = ValhallaRoutingProvider(
        _http(), settings.VALHALLA_URL, SlotRateLimiter(VALHALLA_MIN_INTERVAL_SECONDS, VALHALLA_MAX_WAIT_SECONDS)
    )
    weather = OpenMeteoWeatherProvider(_http(), settings.OPEN_METEO_URL, cache)
    return TripPlanner(routing, weather, WeatherCallBudget(WEATHER_CALLS_PER_MINUTE, WEATHER_CALLS_PER_DAY))


@lru_cache(maxsize=1)
def get_geocoder() -> PhotonGeocoder:
    return PhotonGeocoder(
        _http(), settings.PHOTON_URL, cache, SlotRateLimiter(PHOTON_MIN_INTERVAL_SECONDS, PHOTON_MAX_WAIT_SECONDS)
    )
