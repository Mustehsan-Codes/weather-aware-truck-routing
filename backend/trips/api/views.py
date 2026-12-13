from __future__ import annotations

from django.conf import settings
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

API_VERSION = "1.0.0"


class HealthView(APIView):
    def get(self, request: Request) -> Response:
        return Response(
            {"status": "ok", "version": API_VERSION, "cors_configured": bool(settings.CORS_ALLOWED_ORIGINS)}
        )
