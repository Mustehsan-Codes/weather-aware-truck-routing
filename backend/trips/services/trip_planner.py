"""Orchestrates a trip plan: routes -> checkpoints -> ETAs -> weather -> risk -> recommendation.

Providers and limits are injected, so the whole pipeline runs in tests
against fakes and in production against the real services.
"""

from __future__ import annotations

import string
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone

from trips.domain.checkpoints import CheckpointPosition, build_checkpoints
from trips.domain.eta import TimingProfile, arrival_time, build_timing_profile
from trips.domain.geo import cumulative_distances
from trips.domain.recommendation import (
    CheckpointRisk,
    Recommendation,
    RouteCandidate,
    RouteMetrics,
    compute_metrics,
    recommend,
)
from trips.domain.risk import RiskAssessment, assess_weather
from trips.domain.types import AnalysisStatus, LatLng, WeatherSample
from trips.domain.vehicle import ASSUMED_TARE_WEIGHT_LB, gross_vehicle_weight_lb, gross_vehicle_weight_tonnes
from trips.domain.weather import HourlySeries, sample_at
from trips.errors import TooManyCheckpoints
from trips.providers.rate_limit import WeatherCallBudget
from trips.providers.routing.base import ProviderRoute, RoutingProvider
from trips.providers.weather.base import WeatherProvider
from trips.services.alternatives import RouteSource, find_routes
from trips.services.weather_grid import corridor_cells, snap_to_grid, unique_cells

# Per-plan application limits on weather locations (see TECHNICAL_DECISIONS.md).
MAX_CHECKPOINT_CELLS = 300
MAX_TOTAL_CELLS = 380
# Our conservative estimate of how Open-Meteo counts a 16-day request per
# location (requests over two weeks count as more than one call).
WEIGHTED_CALLS_PER_LOCATION = 1.15
HEATMAP_HOURS = 48


@dataclass(frozen=True)
class PlanRequest:
    origin: LatLng
    origin_label: str
    destination: LatLng
    destination_label: str
    departure: datetime
    payload_lb: float
    interval_miles: float


@dataclass(frozen=True)
class Notice:
    code: str
    message: str


@dataclass(frozen=True)
class PlannedCheckpoint:
    position: CheckpointPosition
    eta: datetime
    weather: WeatherSample | None
    missing_reason: str | None
    assessment: RiskAssessment | None


@dataclass(frozen=True)
class PlannedRoute:
    route_id: str
    name: str
    source: RouteSource
    provider_route: ProviderRoute
    eta_method: str
    arrival: datetime
    checkpoints: list[PlannedCheckpoint]
    metrics: RouteMetrics
    status: AnalysisStatus


@dataclass(frozen=True)
class Heatmap:
    hours: list[datetime]
    points: list[LatLng]
    wind_mph: list[list[float | None]]
    rain_in_hr: list[list[float | None]]
    snow_in_hr: list[list[float | None]]
    corridor_spacing_miles: float | None


@dataclass(frozen=True)
class TripPlan:
    request: PlanRequest
    generated_at: datetime
    gross_vehicle_weight_lb: float
    gross_vehicle_weight_t: float
    tare_weight_lb: float
    routes: list[PlannedRoute]
    recommendation: Recommendation
    heatmap: Heatmap
    notices: list[Notice] = field(default_factory=list)


@dataclass
class _RouteTiming:
    found_route: ProviderRoute
    source: RouteSource
    positions: list[CheckpointPosition]
    profile: TimingProfile
    etas: list[datetime]


class TripPlanner:
    def __init__(
        self,
        routing: RoutingProvider,
        weather: WeatherProvider,
        weather_budget: WeatherCallBudget,
        *,
        clock: Callable[[], datetime] = lambda: datetime.now(timezone.utc),
    ) -> None:
        self.routing = routing
        self.weather = weather
        self.weather_budget = weather_budget
        self.clock = clock

    def plan(self, request: PlanRequest) -> TripPlan:
        notices: list[Notice] = []
        weight_t = gross_vehicle_weight_tonnes(request.payload_lb)

        search = find_routes(self.routing, request.origin, request.destination, weight_t)
        notices.extend(Notice("limited_alternatives", message) for message in search.notices)
        timings = [self._time_route(found.route, found.source, request) for found in search.routes]

        checkpoint_cells = unique_cells(p.point for t in timings for p in t.positions)
        if len(checkpoint_cells) > MAX_CHECKPOINT_CELLS:
            raise TooManyCheckpoints(
                f"This trip needs {len(checkpoint_cells)} weather samples at {request.interval_miles:g}-mile spacing "
                f"(limit {MAX_CHECKPOINT_CELLS}). Choose a wider checkpoint interval or a shorter trip."
            )
        extra_cells, spacing = corridor_cells(
            [t.found_route.points for t in timings], set(checkpoint_cells), MAX_TOTAL_CELLS - len(checkpoint_cells)
        )
        all_cells = checkpoint_cells + extra_cells

        # Reserve the whole cost before any weather call, so a plan never half-runs.
        self.weather_budget.reserve(self.weather.uncached_count(all_cells) * WEIGHTED_CALLS_PER_LOCATION)
        forecasts = self.weather.hourly_forecasts(all_cells)
        series_by_cell: dict[LatLng, HourlySeries | None] = dict(zip(all_cells, forecasts.series, strict=True))
        if forecasts.errors:
            notices.append(
                Notice(
                    "weather_unavailable",
                    "Weather data could not be retrieved for part of the trip. Those stretches are shown as "
                    "not assessed, never as safe.",
                )
            )

        routes = [
            self._assess_route(index, timing, series_by_cell, request.payload_lb)
            for index, timing in enumerate(timings)
        ]
        recommendation = recommend(
            [RouteCandidate(r.route_id, r.name, r.provider_route.duration_seconds, r.metrics) for r in routes]
        )
        heatmap = self._heatmap(request.departure, all_cells, series_by_cell, spacing)

        return TripPlan(
            request=request,
            generated_at=self.clock(),
            gross_vehicle_weight_lb=gross_vehicle_weight_lb(request.payload_lb),
            gross_vehicle_weight_t=weight_t,
            tare_weight_lb=ASSUMED_TARE_WEIGHT_LB,
            routes=routes,
            recommendation=recommendation,
            heatmap=heatmap,
            notices=notices,
        )

    @staticmethod
    def _time_route(route: ProviderRoute, source: RouteSource, request: PlanRequest) -> _RouteTiming:
        # The engine's reported length and the measured length of its shape differ
        # slightly (about 0.1%). Scale to the reported length so checkpoint miles,
        # represented miles and the route distance shown to the user agree.
        measured = cumulative_distances(route.points)
        scale = route.distance_miles / measured[-1] if measured[-1] > 0 and route.distance_miles > 0 else 1.0
        cumulative = [miles * scale for miles in measured]
        positions = build_checkpoints(route.points, cumulative, request.interval_miles)
        profile = build_timing_profile(route.maneuvers, cumulative, route.duration_seconds)
        etas = [arrival_time(request.departure, profile, p.distance_miles) for p in positions]
        return _RouteTiming(route, source, positions, profile, etas)

    @staticmethod
    def _assess_route(
        index: int, timing: _RouteTiming, series_by_cell: dict[LatLng, HourlySeries | None], payload_lb: float
    ) -> PlannedRoute:
        checkpoints = []
        for position, eta in zip(timing.positions, timing.etas, strict=True):
            sampled = sample_at(series_by_cell.get(snap_to_grid(position.point)), eta.astimezone(timezone.utc))
            assessment = assess_weather(sampled.sample, payload_lb) if sampled.sample else None
            checkpoints.append(PlannedCheckpoint(position, eta, sampled.sample, sampled.missing_reason, assessment))

        metrics = compute_metrics(
            [
                CheckpointRisk(c.position.represented_miles, c.assessment.final_risk if c.assessment else None)
                for c in checkpoints
            ]
        )
        letter = string.ascii_uppercase[index]
        candidate = RouteCandidate(
            f"route-{letter.lower()}", f"Route {letter}", timing.found_route.duration_seconds, metrics
        )
        return PlannedRoute(
            route_id=candidate.route_id,
            name=candidate.name,
            source=timing.source,
            provider_route=timing.found_route,
            eta_method=timing.profile.method,
            arrival=timing.etas[-1],
            checkpoints=checkpoints,
            metrics=metrics,
            status=candidate.status,
        )

    @staticmethod
    def _heatmap(
        departure: datetime,
        cells: Sequence[LatLng],
        series_by_cell: dict[LatLng, HourlySeries | None],
        spacing: float | None,
    ) -> Heatmap:
        """Weather at every lookup cell for departure + 0..48 h (forecast time, not arrival time)."""
        hours = [departure.astimezone(timezone.utc) + timedelta(hours=h) for h in range(HEATMAP_HOURS + 1)]
        wind, rain, snow = [], [], []
        for cell in cells:
            series = series_by_cell.get(cell)
            samples = [sample_at(series, moment).sample for moment in hours]
            wind.append([round(s.wind_mph, 1) if s else None for s in samples])
            rain.append([round(s.rain_in_hr, 3) if s else None for s in samples])
            snow.append([round(s.snow_in_hr, 3) if s else None for s in samples])
        return Heatmap(hours, list(cells), wind, rain, snow, spacing)
