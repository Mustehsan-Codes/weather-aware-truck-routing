"""In-process limits that protect the free public providers.

Both classes are the authoritative protection for upstream services: every
check-and-update happens under one lock, so concurrent requests can't slip
past them. They are per process, which is why production runs a single
Gunicorn worker (threads share these objects). Scaling out would need a
shared store such as Redis behind the same interface.
"""

from __future__ import annotations

import math
import threading
import time
from collections import deque
from collections.abc import Callable
from datetime import datetime, timedelta, timezone

from trips.errors import ServerBusy, WeatherBudgetExhausted


class SlotRateLimiter:
    """Spaces calls at least `min_interval_seconds` apart (e.g. Valhalla's 1 request/second).

    A caller reserves the next free slot under the lock and sleeps outside it.
    If that slot is more than `max_wait_seconds` away, the caller is refused
    instead of queueing indefinitely.
    """

    def __init__(
        self,
        min_interval_seconds: float,
        max_wait_seconds: float,
        *,
        clock: Callable[[], float] = time.monotonic,
        sleep: Callable[[float], None] = time.sleep,
    ) -> None:
        self.min_interval_seconds = min_interval_seconds
        self.max_wait_seconds = max_wait_seconds
        self._clock = clock
        self._sleep = sleep
        self._lock = threading.Lock()
        self._next_free_at = 0.0

    def acquire(self) -> None:
        with self._lock:
            now = self._clock()
            slot = max(now, self._next_free_at)
            wait = slot - now
            if wait > self.max_wait_seconds:
                raise ServerBusy(
                    "The routing service is busy. Please try again shortly.",
                    retry_after_seconds=math.ceil(wait),
                )
            self._next_free_at = slot + self.min_interval_seconds
        if wait > 0:
            self._sleep(wait)


class WeatherCallBudget:
    """Sliding per-minute and per-UTC-day budget of weighted weather API calls.

    These are application limits chosen below the provider's published free
    limits; the provider may still throttle earlier (e.g. on a shared IP).
    """

    WINDOW_SECONDS = 60.0

    def __init__(
        self,
        per_minute: float,
        per_day: float,
        *,
        clock: Callable[[], float] = time.time,
    ) -> None:
        self.per_minute = per_minute
        self.per_day = per_day
        self._clock = clock
        self._lock = threading.Lock()
        self._window: deque[tuple[float, float]] = deque()  # (timestamp, cost)
        self._window_total = 0.0
        self._day: str | None = None
        self._day_total = 0.0

    def reserve(self, cost: float) -> None:
        """Atomically reserve `cost` calls or raise WeatherBudgetExhausted."""
        if cost <= 0:
            return
        with self._lock:
            now = self._clock()
            while self._window and now - self._window[0][0] >= self.WINDOW_SECONDS:
                self._window_total -= self._window.popleft()[1]

            today = datetime.fromtimestamp(now, tz=timezone.utc).strftime("%Y-%m-%d")
            if today != self._day:
                self._day, self._day_total = today, 0.0

            if self._window_total + cost > self.per_minute:
                oldest = self._window[0][0] if self._window else now
                retry = max(1, math.ceil(oldest + self.WINDOW_SECONDS - now))
                raise WeatherBudgetExhausted(
                    "Weather lookups are temporarily at capacity. Please try again in about a minute.",
                    retry_after_seconds=retry,
                )
            if self._day_total + cost > self.per_day:
                midnight = datetime.fromtimestamp(now, tz=timezone.utc).replace(
                    hour=0, minute=0, second=0, microsecond=0
                ) + timedelta(days=1)
                raise WeatherBudgetExhausted(
                    "The daily weather lookup allowance for this demo is used up. Please try again tomorrow.",
                    retry_after_seconds=max(1, math.ceil(midnight.timestamp() - now)),
                )

            self._window.append((now, cost))
            self._window_total += cost
            self._day_total += cost

    @property
    def used_this_minute(self) -> float:
        with self._lock:
            return self._window_total
