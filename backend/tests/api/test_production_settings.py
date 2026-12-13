"""Production settings are evaluated in a fresh interpreter so env vars apply cleanly."""

import os
import subprocess
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[2]


def run_django(args: list[str], env_overrides: dict[str, str]) -> subprocess.CompletedProcess[str]:
    env = {k: v for k, v in os.environ.items() if not k.startswith(("DJANGO_", "CORS_", "VERCEL_"))}
    env.update({"DJANGO_SETTINGS_MODULE": "config.settings", **env_overrides})
    return subprocess.run(  # noqa: S603 - fixed argv, test-only
        [sys.executable, "manage.py", *args], cwd=BACKEND_DIR, env=env, capture_output=True, text=True, check=False
    )


def test_missing_secret_key_fails_fast_in_production():
    result = run_django(["check"], {"DJANGO_DEBUG": "false"})
    assert result.returncode != 0
    assert "DJANGO_SECRET_KEY" in result.stderr


def test_deploy_check_passes_with_hosted_environment():
    result = run_django(
        ["check", "--deploy", "--fail-level", "WARNING"],
        {
            "DJANGO_DEBUG": "false",
            "DJANGO_SECRET_KEY": "x" * 64 + "-production-like-secret-for-tests",
            "VERCEL_PROJECT_PRODUCTION_URL": "weather-routing-api.vercel.app",
            "CORS_ALLOWED_ORIGINS": "https://weather-routing-web.vercel.app",
        },
    )
    assert result.returncode == 0, result.stderr


def test_vercel_hostnames_are_allowed():
    code = "from django.conf import settings; print(settings.ALLOWED_HOSTS)"
    env = {
        "DJANGO_DEBUG": "false",
        "DJANGO_SECRET_KEY": "s" * 60,
        "VERCEL_PROJECT_PRODUCTION_URL": "weather-routing-api.vercel.app",
        "VERCEL_URL": "weather-routing-api-abc123.vercel.app",
    }
    result = run_django(["shell", "-c", code], env)
    assert "weather-routing-api.vercel.app" in result.stdout
    assert "weather-routing-api-abc123.vercel.app" in result.stdout
