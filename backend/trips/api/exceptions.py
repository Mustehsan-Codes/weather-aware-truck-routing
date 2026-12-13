"""One error shape for every failure: {"error": {"code", "message", "details"?}}."""

from __future__ import annotations

import logging
from typing import Any

from django.core.exceptions import RequestDataTooBig
from rest_framework import exceptions as drf_exceptions
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import exception_handler

from trips import errors

logger = logging.getLogger(__name__)

STATUS_BY_ERROR: dict[type[errors.TripPlanningError], int] = {
    errors.NoRouteFound: status.HTTP_422_UNPROCESSABLE_ENTITY,
    errors.TooManyCheckpoints: status.HTTP_422_UNPROCESSABLE_ENTITY,
    errors.WeatherBudgetExhausted: status.HTTP_429_TOO_MANY_REQUESTS,
    errors.ServerBusy: status.HTTP_503_SERVICE_UNAVAILABLE,
    errors.ProviderError: status.HTTP_503_SERVICE_UNAVAILABLE,
}


def error_response(
    code: str, message: str, http_status: int, details: Any = None, retry_after: int | None = None
) -> Response:
    body: dict[str, Any] = {"code": code, "message": message}
    if details is not None:
        body["details"] = details
    headers = {"Retry-After": str(retry_after)} if retry_after else None
    return Response({"error": body}, status=http_status, headers=headers)


def api_exception_handler(exc: Exception, context: dict[str, Any]) -> Response | None:
    if isinstance(exc, errors.TripPlanningError):
        http_status = next(
            (code for cls, code in STATUS_BY_ERROR.items() if isinstance(exc, cls)),
            status.HTTP_500_INTERNAL_SERVER_ERROR,
        )
        return error_response(exc.code, exc.message, http_status, retry_after=exc.retry_after_seconds)

    if isinstance(exc, RequestDataTooBig):
        return error_response(
            "payload_too_large", "The request body is too large.", status.HTTP_413_REQUEST_ENTITY_TOO_LARGE
        )
    if isinstance(exc, drf_exceptions.ValidationError):
        return error_response("invalid_input", "Some fields are invalid.", status.HTTP_400_BAD_REQUEST, exc.detail)
    if isinstance(exc, drf_exceptions.Throttled):
        wait = int(exc.wait) if exc.wait else None
        return error_response(
            "rate_limited", "Too many requests. Please wait a moment and try again.", exc.status_code, retry_after=wait
        )

    response = exception_handler(exc, context)
    if response is not None:
        detail = (
            response.data.get("detail", "Request failed.") if isinstance(response.data, dict) else "Request failed."
        )
        return error_response(getattr(exc, "default_code", "error"), str(detail), response.status_code)

    logger.exception("Unhandled error while processing %s", context.get("request"))
    return error_response("internal_error", "Something went wrong on our side.", status.HTTP_500_INTERNAL_SERVER_ERROR)
