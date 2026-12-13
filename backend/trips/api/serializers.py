"""Request validation for the trip planning API. The server never trusts client-side checks."""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any, ClassVar

from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework import serializers

from trips.domain.geo import haversine_miles
from trips.domain.types import LatLng
from trips.services.trip_planner import PlanRequest

CHECKPOINT_INTERVALS_MILES = (10, 25, 50)
MAX_PAYLOAD_LB = 80_000
MIN_TRIP_MILES = 1.0
MAX_STRAIGHT_LINE_MILES = 1_500
DEPARTURE_PAST_TOLERANCE = timedelta(hours=1)
# Keeps every arrival time plus the 48 h heatmap window inside the 16-day forecast.
DEPARTURE_MAX_AHEAD = timedelta(days=7)


class AwareDateTimeField(serializers.Field[datetime, str, str, Any]):
    """ISO-8601 datetime that must include a UTC offset (no guessing the time zone)."""

    default_error_messages: ClassVar[dict[str, str]] = {
        "invalid": "Enter a valid ISO-8601 date and time.",
        "naive": "Include a time zone offset, e.g. 2026-12-14T08:00:00-06:00.",
    }

    def to_internal_value(self, data: Any) -> datetime:
        try:
            parsed = parse_datetime(data) if isinstance(data, str) else None
        except ValueError:
            parsed = None
        if parsed is None:
            self.fail("invalid")
            raise AssertionError("unreachable")  # self.fail always raises
        if parsed.tzinfo is None:
            self.fail("naive")
        return parsed

    def to_representation(self, value: datetime) -> str:
        return value.isoformat()


class LocationSerializer(serializers.Serializer[dict[str, Any]]):
    label = serializers.CharField(max_length=200, trim_whitespace=True)
    lat = serializers.FloatField(min_value=-90, max_value=90)
    lon = serializers.FloatField(min_value=-180, max_value=180)


class PlanRequestSerializer(serializers.Serializer[dict[str, Any]]):
    origin = LocationSerializer()
    destination = LocationSerializer()
    departure_time = AwareDateTimeField()
    payload_weight_lb = serializers.FloatField(min_value=1, max_value=MAX_PAYLOAD_LB)
    checkpoint_interval_miles = serializers.ChoiceField(choices=CHECKPOINT_INTERVALS_MILES)

    def validate_departure_time(self, value: datetime) -> datetime:
        now = timezone.now()
        if value < now - DEPARTURE_PAST_TOLERANCE:
            raise serializers.ValidationError("Departure can't be more than 1 hour in the past.")
        if value > now + DEPARTURE_MAX_AHEAD:
            raise serializers.ValidationError("Departure must be within the next 7 days (forecast horizon).")
        return value

    def validate(self, attrs: dict[str, Any]) -> dict[str, Any]:
        origin = LatLng(attrs["origin"]["lat"], attrs["origin"]["lon"])
        destination = LatLng(attrs["destination"]["lat"], attrs["destination"]["lon"])
        distance = haversine_miles(origin, destination)
        if distance < MIN_TRIP_MILES:
            raise serializers.ValidationError({"destination": "Destination must be different from the origin."})
        if distance > MAX_STRAIGHT_LINE_MILES:
            raise serializers.ValidationError(
                {"destination": f"Trips are limited to {MAX_STRAIGHT_LINE_MILES:,} miles in a straight line."}
            )
        return attrs

    def to_plan_request(self) -> PlanRequest:
        data = self.validated_data
        return PlanRequest(
            origin=LatLng(data["origin"]["lat"], data["origin"]["lon"]),
            origin_label=data["origin"]["label"],
            destination=LatLng(data["destination"]["lat"], data["destination"]["lon"]),
            destination_label=data["destination"]["label"],
            departure=data["departure_time"],
            payload_lb=data["payload_weight_lb"],
            interval_miles=float(data["checkpoint_interval_miles"]),
        )


class GeocodeQuerySerializer(serializers.Serializer[dict[str, Any]]):
    q = serializers.CharField(min_length=3, max_length=120, trim_whitespace=True)
