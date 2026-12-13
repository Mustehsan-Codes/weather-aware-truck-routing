import threading
from concurrent.futures import ThreadPoolExecutor
from itertools import pairwise

import pytest

from trips.errors import ServerBusy, WeatherBudgetExhausted
from trips.providers.rate_limit import SlotRateLimiter, WeatherCallBudget


class FakeClock:
    """Shared virtual clock; sleeping advances nobody else's time, it just records."""

    def __init__(self) -> None:
        self.now = 1_000.0
        self.lock = threading.Lock()

    def __call__(self) -> float:
        with self.lock:
            return self.now


def test_concurrent_callers_get_slots_at_least_the_interval_apart():
    clock = FakeClock()
    granted: list[float] = []
    record_lock = threading.Lock()

    def sleep(seconds: float) -> None:
        with record_lock:
            granted.append(clock() + seconds)

    limiter = SlotRateLimiter(1.1, max_wait_seconds=20, clock=clock, sleep=sleep)
    barrier = threading.Barrier(8)

    def call() -> None:
        barrier.wait()
        limiter.acquire()

    with ThreadPoolExecutor(8) as pool:
        for future in [pool.submit(call) for _ in range(8)]:
            future.result()

    # One caller goes immediately (no sleep); the other 7 sleep until their slot.
    slots = sorted([clock.now, *granted])
    gaps = [b - a for a, b in pairwise(slots)]
    assert len(slots) == 8
    assert all(gap >= 1.1 - 1e-9 for gap in gaps)


def test_waits_beyond_the_maximum_are_refused_not_queued():
    clock = FakeClock()
    limiter = SlotRateLimiter(1.1, max_wait_seconds=20, clock=clock, sleep=lambda _: None)
    accepted = 0
    with pytest.raises(ServerBusy) as excinfo:
        for _ in range(100):
            limiter.acquire()
            accepted += 1
    assert accepted == 19  # slots at 0, 1.1, ... up to 19.8 s of waiting
    assert excinfo.value.retry_after_seconds and excinfo.value.retry_after_seconds > 20


def test_budget_reservations_are_atomic_under_contention():
    budget = WeatherCallBudget(per_minute=450, per_day=8_000, clock=FakeClock())
    barrier = threading.Barrier(20)
    outcomes: list[bool] = []
    lock = threading.Lock()

    def reserve() -> None:
        barrier.wait()
        try:
            budget.reserve(60)
            ok = True
        except WeatherBudgetExhausted:
            ok = False
        with lock:
            outcomes.append(ok)

    with ThreadPoolExecutor(20) as pool:
        for future in [pool.submit(reserve) for _ in range(20)]:
            future.result()

    assert outcomes.count(True) == 7  # 7 x 60 = 420 <= 450; an 8th would make 480
    assert budget.used_this_minute == 420


def test_budget_window_slides_and_reports_retry_after():
    clock = FakeClock()
    budget = WeatherCallBudget(per_minute=100, per_day=1_000, clock=clock)
    budget.reserve(80)
    with pytest.raises(WeatherBudgetExhausted) as excinfo:
        budget.reserve(30)
    assert 1 <= excinfo.value.retry_after_seconds <= 60
    clock.now += 60
    budget.reserve(30)


def test_daily_budget_is_enforced():
    clock = FakeClock()
    budget = WeatherCallBudget(per_minute=100, per_day=150, clock=clock)
    budget.reserve(100)
    clock.now += 61
    with pytest.raises(WeatherBudgetExhausted) as excinfo:
        budget.reserve(60)
    assert "daily" in excinfo.value.message
