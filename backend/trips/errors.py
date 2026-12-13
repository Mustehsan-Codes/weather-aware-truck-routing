"""Application errors. The API layer maps each `code` to an HTTP status."""

from __future__ import annotations


class TripPlanningError(Exception):
    code = "internal_error"

    def __init__(self, message: str, *, retry_after_seconds: int | None = None) -> None:
        super().__init__(message)
        self.message = message
        self.retry_after_seconds = retry_after_seconds


class InvalidWeatherValue(TripPlanningError, ValueError):
    code = "invalid_weather_value"


class NoRouteFound(TripPlanningError):
    code = "no_route_found"


class TooManyCheckpoints(TripPlanningError):
    code = "too_many_checkpoints"


class WeatherBudgetExhausted(TripPlanningError):
    code = "weather_budget_exhausted"


class ServerBusy(TripPlanningError):
    code = "server_busy"


class ProviderError(TripPlanningError):
    """Base class for failures talking to an external provider."""

    code = "provider_error"


class RoutingUnavailable(ProviderError):
    code = "routing_unavailable"


class WeatherUnavailable(ProviderError):
    code = "weather_unavailable"


class GeocodingUnavailable(ProviderError):
    code = "geocoding_unavailable"


class UpstreamTimeout(ProviderError):
    code = "upstream_timeout"
