import json
from pathlib import Path
from typing import Any

import pytest

from trips.providers.http import HttpClient
from trips.providers.rate_limit import SlotRateLimiter

FIXTURES = Path(__file__).parent / "fixtures"


def load_fixture(name: str) -> Any:
    return json.loads((FIXTURES / name).read_text())


class DictCache:
    """Minimal stand-in for Django's cache API."""

    def __init__(self) -> None:
        self.data: dict[str, Any] = {}

    def get(self, key: str, default: Any = None) -> Any:
        return self.data.get(key, default)

    def set(self, key: str, value: Any, timeout: float | None = None) -> None:
        self.data[key] = value


@pytest.fixture
def http_client() -> HttpClient:
    return HttpClient("test-agent/1.0", connect_timeout=2, read_timeout=2, max_retries=2, backoff_factor=0)


@pytest.fixture
def no_wait_limiter() -> SlotRateLimiter:
    return SlotRateLimiter(0, 60, sleep=lambda _: None)


@pytest.fixture
def dict_cache() -> DictCache:
    return DictCache()
