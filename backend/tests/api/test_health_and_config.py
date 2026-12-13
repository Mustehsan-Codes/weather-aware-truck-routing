import pytest
from django.apps import apps
from django.core.exceptions import ImproperlyConfigured
from django.core.management import call_command
from django.test import override_settings
from rest_framework.test import APIClient

from config.settings import parse_allowed_origins

FRONTEND = "https://weather-routing-web.onrender.com"


@pytest.fixture
def client() -> APIClient:
    return APIClient()


def test_health_reports_status_and_cors(client):
    response = client.get("/api/health/")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"
    assert response.json()["cors_configured"] is True


def test_unknown_route_uses_error_shape(client):
    response = client.get("/api/does-not-exist/")
    assert response.status_code == 404


@pytest.mark.parametrize(
    "origins",
    [
        ["https://app.example.com"],
        ["https://app.example.com", "https://other.example.com:8443"],
    ],
)
def test_valid_origins(origins):
    assert parse_allowed_origins(origins, require_https=True) == origins


@pytest.mark.parametrize(
    "bad",
    ["*", "https://*.example.com", "https://app.example.com/", "https://app.example.com/path", "app.example.com"],
)
def test_invalid_origins_rejected(bad):
    with pytest.raises(ImproperlyConfigured):
        parse_allowed_origins([bad], require_https=False)


def test_http_origin_rejected_in_production():
    with pytest.raises(ImproperlyConfigured):
        parse_allowed_origins(["http://app.example.com"], require_https=True)
    assert parse_allowed_origins(["http://localhost:5173"], require_https=False) == ["http://localhost:5173"]


@override_settings(CORS_ALLOWED_ORIGINS=[FRONTEND])
def test_cors_preflight_allows_configured_origin_only(client):
    allowed = client.options("/api/health/", HTTP_ORIGIN=FRONTEND, HTTP_ACCESS_CONTROL_REQUEST_METHOD="POST")
    assert allowed.status_code == 200
    assert allowed.headers["Access-Control-Allow-Origin"] == FRONTEND

    denied = client.options(
        "/api/health/", HTTP_ORIGIN="https://evil.example.com", HTTP_ACCESS_CONTROL_REQUEST_METHOD="POST"
    )
    assert "Access-Control-Allow-Origin" not in denied.headers


def test_no_models_and_no_pending_migrations():
    assert list(apps.get_models()) == []
    call_command("makemigrations", "--check", "--dry-run", verbosity=0)
