"""Shared HTTP client for external providers: timeouts, bounded retries, JSON decoding."""

from __future__ import annotations

import threading
from typing import Any

import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

from trips.errors import ProviderError, UpstreamTimeout

RETRYABLE_STATUSES = (429, 502, 503, 504)


class UpstreamHttpError(ProviderError):
    """Non-2xx response; adapters inspect `status_code`/`payload` to decide what it means."""

    def __init__(self, service: str, status_code: int, payload: Any) -> None:
        super().__init__(f"{service} returned HTTP {status_code}")
        self.status_code = status_code
        self.payload = payload


class HttpClient:
    """Thread-safe JSON client. Each worker thread gets its own pooled Session."""

    def __init__(
        self,
        user_agent: str,
        *,
        connect_timeout: float = 5.0,
        read_timeout: float = 20.0,
        max_retries: int = 2,
        backoff_factor: float = 0.5,
    ) -> None:
        self.user_agent = user_agent
        self.timeout = (connect_timeout, read_timeout)
        self.max_retries = max_retries
        self.backoff_factor = backoff_factor
        self._local = threading.local()

    def _session(self) -> requests.Session:
        session: requests.Session | None = getattr(self._local, "session", None)
        if session is None:
            retry = Retry(
                total=self.max_retries,
                connect=self.max_retries,
                read=self.max_retries,
                status=self.max_retries,
                status_forcelist=RETRYABLE_STATUSES,
                allowed_methods=frozenset({"GET", "POST"}),  # our POSTs (route queries) are idempotent
                backoff_factor=self.backoff_factor,
                # A provider's Retry-After could ask for minutes; we keep waits bounded
                # and report the failure instead.
                respect_retry_after_header=False,
                raise_on_status=False,
            )
            session = requests.Session()
            session.headers.update({"User-Agent": self.user_agent, "Accept": "application/json"})
            session.mount("https://", HTTPAdapter(max_retries=retry))
            session.mount("http://", HTTPAdapter(max_retries=retry))
            self._local.session = session
        return session

    def request_json(
        self,
        method: str,
        url: str,
        *,
        service: str,
        unavailable_error: type[ProviderError] = ProviderError,
        params: dict[str, Any] | None = None,
        json_body: dict[str, Any] | None = None,
    ) -> Any:
        try:
            response = self._session().request(method, url, params=params, json=json_body, timeout=self.timeout)
        except requests.Timeout as exc:
            raise UpstreamTimeout(f"The {service} service did not respond in time.") from exc
        except requests.RequestException as exc:
            raise unavailable_error(f"The {service} service could not be reached.") from exc

        if response.status_code >= 400:
            try:
                payload = response.json()
            except ValueError:
                payload = None
            raise UpstreamHttpError(service, response.status_code, payload)

        try:
            return response.json()
        except ValueError as exc:
            raise unavailable_error(f"The {service} service returned an invalid response.") from exc
