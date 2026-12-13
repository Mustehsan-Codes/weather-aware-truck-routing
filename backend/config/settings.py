"""Django settings, configured entirely from environment variables.

See backend/.env.example for every variable and its default.
"""

from __future__ import annotations

import logging
import os
from pathlib import Path
from urllib.parse import urlsplit

from django.core.exceptions import ImproperlyConfigured

BASE_DIR = Path(__file__).resolve().parent.parent
logger = logging.getLogger(__name__)


def env_bool(name: str, default: bool = False) -> bool:
    value = os.environ.get(name)
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def env_list(name: str) -> list[str]:
    return [item.strip() for item in os.environ.get(name, "").split(",") if item.strip()]


def parse_allowed_origins(raw_origins: list[str], *, require_https: bool) -> list[str]:
    """Validate CORS origins: exact scheme://host[:port], no wildcards or paths."""
    origins = []
    for origin in raw_origins:
        parts = urlsplit(origin)
        if origin == "*" or "*" in origin:
            raise ImproperlyConfigured("CORS_ALLOWED_ORIGINS must list exact origins, not wildcards")
        if parts.scheme not in {"http", "https"} or not parts.netloc:
            raise ImproperlyConfigured(f"Invalid CORS origin {origin!r}: expected scheme://host")
        if parts.path or parts.query or parts.fragment:
            raise ImproperlyConfigured(f"Invalid CORS origin {origin!r}: remove the path or trailing slash")
        if require_https and parts.scheme != "https":
            raise ImproperlyConfigured(f"CORS origin {origin!r} must use https in production")
        origins.append(origin)
    return origins


DEBUG = env_bool("DJANGO_DEBUG", default=False)

SECRET_KEY = os.environ.get("DJANGO_SECRET_KEY", "")
if not SECRET_KEY:
    if not DEBUG:
        raise ImproperlyConfigured("DJANGO_SECRET_KEY must be set when DJANGO_DEBUG is off")
    SECRET_KEY = "insecure-local-development-key"  # noqa: S105 - only used with DEBUG on

ALLOWED_HOSTS = env_list("DJANGO_ALLOWED_HOSTS") or (["localhost", "127.0.0.1"] if DEBUG else [])
# Vercel sets these to the project's production hostname and to the hostname of
# the current deployment (no scheme), e.g. my-api.vercel.app.
for _platform_host in ("VERCEL_PROJECT_PRODUCTION_URL", "VERCEL_URL"):
    if os.environ.get(_platform_host):
        ALLOWED_HOSTS.append(os.environ[_platform_host])

CORS_ALLOWED_ORIGINS = parse_allowed_origins(env_list("CORS_ALLOWED_ORIGINS"), require_https=not DEBUG)
if DEBUG and not CORS_ALLOWED_ORIGINS:
    CORS_ALLOWED_ORIGINS = ["http://localhost:5173", "http://127.0.0.1:5173"]
if not DEBUG and not CORS_ALLOWED_ORIGINS:
    logger.warning("CORS_ALLOWED_ORIGINS is empty: browsers on other origins cannot call this API")
CORS_ALLOW_METHODS = ["GET", "POST", "OPTIONS"]
CORS_PREFLIGHT_MAX_AGE = 3600

INSTALLED_APPS = [
    "corsheaders",
    "rest_framework",
    "trips",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.gzip.GZipMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"

# No data is persisted. An in-memory SQLite database keeps Django's database
# layer valid (system checks, test runner) without writing any file.
DATABASES = {"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": ":memory:"}}

# Process-local cache. The throttles and provider rate limiters share it within
# one server instance (see docs/TECHNICAL_DECISIONS.md for the hosting caveat).
CACHES = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache", "LOCATION": "trips"}}

TEMPLATES: list[dict[str, object]] = []
LANGUAGE_CODE = "en-us"
TIME_ZONE = "UTC"
USE_I18N = False
USE_TZ = True
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
DATA_UPLOAD_MAX_MEMORY_SIZE = 10 * 1024  # request bodies are tiny JSON objects

REST_FRAMEWORK = {
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    "DEFAULT_PARSER_CLASSES": ["rest_framework.parsers.JSONParser"],
    "DEFAULT_AUTHENTICATION_CLASSES": [],
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.AllowAny"],
    "UNAUTHENTICATED_USER": None,
    "EXCEPTION_HANDLER": "trips.api.exceptions.api_exception_handler",
    # Supplementary abuse protection only; see trips/api/throttles.py.
    "DEFAULT_THROTTLE_RATES": {
        "plan": os.environ.get("PLAN_THROTTLE_RATE", "6/min"),
        "geocode": os.environ.get("GEOCODE_THROTTLE_RATE", "60/min"),
    },
}

# External providers. All are free and keyless; see README "Data sources".
OUTBOUND_USER_AGENT = os.environ.get(
    "OUTBOUND_USER_AGENT",
    "weather-aware-truck-routing/1.0 (+https://github.com/Mustehsan-Codes/weather-aware-truck-routing)",
)
VALHALLA_URL = os.environ.get("VALHALLA_URL", "https://valhalla1.openstreetmap.de/route")
OPEN_METEO_URL = os.environ.get("OPEN_METEO_URL", "https://api.open-meteo.com/v1/forecast")
PHOTON_URL = os.environ.get("PHOTON_URL", "https://photon.komoot.io/api/")

if not DEBUG:
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
    SECURE_SSL_REDIRECT = env_bool("DJANGO_SECURE_SSL_REDIRECT", default=True)
    SECURE_HSTS_SECONDS = 60 * 60 * 24 * 30
    SECURE_HSTS_INCLUDE_SUBDOMAINS = True
    SECURE_CONTENT_TYPE_NOSNIFF = True
    SESSION_COOKIE_SECURE = True
    CSRF_COOKIE_SECURE = True
    # Platform health checks may come in over plain HTTP inside the host's network.
    SECURE_REDIRECT_EXEMPT = [r"^api/health/$"]

SILENCED_SYSTEM_CHECKS = [
    # The API is stateless JSON with no cookies, sessions or authentication,
    # so there is nothing for CSRF to protect.
    "security.W003",
    # HSTS preload is a decision for the owner of the whole domain; the app is
    # served from a shared vercel.app subdomain.
    "security.W021",
]

LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {"plain": {"format": "%(asctime)s %(levelname)s %(name)s: %(message)s"}},
    "handlers": {"console": {"class": "logging.StreamHandler", "formatter": "plain"}},
    "root": {"handlers": ["console"], "level": os.environ.get("LOG_LEVEL", "INFO")},
}
