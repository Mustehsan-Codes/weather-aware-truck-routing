from __future__ import annotations

from django.conf import settings
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from trips.api import providers
from trips.api.presenters import present_plan
from trips.api.serializers import GeocodeQuerySerializer, PlanRequestSerializer

API_VERSION = "1.0.0"


class HealthView(APIView):
    def get(self, request: Request) -> Response:
        return Response(
            {"status": "ok", "version": API_VERSION, "cors_configured": bool(settings.CORS_ALLOWED_ORIGINS)}
        )


class TripPlanView(APIView):
    # DRF's cache-based throttle is a supplementary per-client safeguard; its
    # read-modify-write isn't atomic, so the lock-based provider limiters in
    # trips/providers/rate_limit.py remain the authoritative protection.
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "plan"

    def post(self, request: Request) -> Response:
        serializer = PlanRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        plan = providers.get_trip_planner().plan(serializer.to_plan_request())
        return Response(present_plan(plan))


class GeocodeView(APIView):
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "geocode"

    def get(self, request: Request) -> Response:
        serializer = GeocodeQuerySerializer(data=request.query_params)
        serializer.is_valid(raise_exception=True)
        places = providers.get_geocoder().search(serializer.validated_data["q"])
        return Response({"results": [{"label": p.label, "lat": p.lat, "lon": p.lon} for p in places]})
