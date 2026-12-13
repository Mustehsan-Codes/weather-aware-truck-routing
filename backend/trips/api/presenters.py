"""JSON representation of a trip plan. The contract is documented in docs/API.md.

Units are in every field name (miles, minutes, mph, in/hr, lb). Times are
ISO-8601 in UTC. Risk levels are "low" | "moderate" | "high" | "severe" |
"no_travel", or "unknown" when weather is unavailable.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from trips.domain.geo import simplify_line
from trips.domain.types import RiskLevel
from trips.services.trip_planner import PlannedCheckpoint, PlannedRoute, TripPlan

# ~50 m: invisible at route-overview zoom, cuts geometry size by ~90 %.
DISPLAY_SIMPLIFY_DEGREES = 0.0005
UNKNOWN_RISK = "unknown"


def _time(value: datetime) -> str:
    return value.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def _risk(level: RiskLevel | None) -> str:
    return level.api_value if level is not None else UNKNOWN_RISK


def _checkpoint(checkpoint: PlannedCheckpoint) -> dict[str, Any]:
    weather = checkpoint.weather
    assessment = checkpoint.assessment
    return {
        "seq": checkpoint.position.seq,
        "lat": round(checkpoint.position.point.lat, 5),
        "lon": round(checkpoint.position.point.lon, 5),
        "distance_miles": round(checkpoint.position.distance_miles, 2),
        "represented_miles": round(checkpoint.position.represented_miles, 2),
        "eta": _time(checkpoint.eta),
        "weather": None
        if weather is None
        else {
            "wind_mph": round(weather.wind_mph, 1),
            "rain_in_hr": round(weather.rain_in_hr, 3),
            "snow_in_hr": round(weather.snow_in_hr, 3),
            "forecast_hour": _time(weather.forecast_time),
        },
        "wind_risk": _risk(assessment.wind_risk if assessment else None),
        "rain_risk": _risk(assessment.rain_risk if assessment else None),
        "snow_risk": _risk(assessment.snow_risk if assessment else None),
        "load_adjusted_wind_risk": _risk(assessment.load_adjusted_wind_risk if assessment else None),
        "load_rule_applied": assessment.load_rule_applied if assessment else None,
        "final_risk": _risk(assessment.final_risk if assessment else None),
        "reasons": list(assessment.reasons) if assessment else [checkpoint.missing_reason or "Weather unavailable"],
    }


def _route(route: PlannedRoute) -> dict[str, Any]:
    provider_route = route.provider_route
    geometry = simplify_line(provider_route.points, DISPLAY_SIMPLIFY_DEGREES)
    metrics = route.metrics
    return {
        "id": route.route_id,
        "name": route.name,
        "source": route.source,
        "distance_miles": round(provider_route.distance_miles, 1),
        "duration_minutes": round(provider_route.duration_seconds / 60, 1),
        "arrival_time": _time(route.arrival),
        "eta_method": route.eta_method,
        "summary": " / ".join(provider_route.road_names) if provider_route.road_names else "",
        "geometry": {
            "type": "LineString",
            "coordinates": [[round(p.lon, 5), round(p.lat, 5)] for p in geometry],
        },
        "analysis_status": route.status.value,
        "metrics": {
            "severe_miles": round(metrics.severe_miles, 1),
            "high_miles": round(metrics.high_miles, 1),
            "no_travel_miles": round(metrics.no_travel_miles, 1),
            "unknown_miles": round(metrics.unknown_miles, 1),
            "known_miles": round(metrics.known_miles, 1),
            "average_risk": round(metrics.average_risk, 3) if metrics.average_risk is not None else None,
        },
        "checkpoints": [_checkpoint(c) for c in route.checkpoints],
    }


def present_plan(plan: TripPlan) -> dict[str, Any]:
    request = plan.request
    recommendation = plan.recommendation
    heatmap = plan.heatmap
    return {
        "generated_at": _time(plan.generated_at),
        "input": {
            "origin": {"label": request.origin_label, "lat": request.origin.lat, "lon": request.origin.lon},
            "destination": {
                "label": request.destination_label,
                "lat": request.destination.lat,
                "lon": request.destination.lon,
            },
            "departure_time": _time(request.departure),
            "payload_weight_lb": request.payload_lb,
            "checkpoint_interval_miles": request.interval_miles,
        },
        "assumptions": {
            "tare_weight_lb": plan.tare_weight_lb,
            "gross_vehicle_weight_lb": plan.gross_vehicle_weight_lb,
            "gross_vehicle_weight_t": plan.gross_vehicle_weight_t,
        },
        "notices": [{"code": n.code, "message": n.message} for n in plan.notices],
        "routes": [_route(r) for r in plan.routes],
        "recommendation": {
            "status": recommendation.status.value,
            "route_id": recommendation.route_id,
            "explanation": recommendation.explanation,
            "ranking": [
                {"route_id": e.route_id, "status": e.status.value, "tier": e.tier, "eligible": e.eligible}
                for e in recommendation.ranking
            ],
        },
        "heatmap": {
            "hours": [_time(h) for h in heatmap.hours],
            "points": [[round(p.lon, 2), round(p.lat, 2)] for p in heatmap.points],
            "series": {
                "wind_mph": heatmap.wind_mph,
                "rain_in_hr": heatmap.rain_in_hr,
                "snow_in_hr": heatmap.snow_in_hr,
            },
            "corridor_spacing_miles": round(heatmap.corridor_spacing_miles, 1)
            if heatmap.corridor_spacing_miles
            else None,
        },
    }
