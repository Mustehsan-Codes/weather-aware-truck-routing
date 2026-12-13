"""Route metrics, analysis status and the recommendation.

Ranking follows the assessment's priorities, in order: fewest Severe miles,
fewest High miles, lowest average risk, shortest travel time. On top of that,
two safety policies (documented in TECHNICAL_DECISIONS.md):

- A route with any No Travel stretch is "blocked" and is never recommended.
- Missing weather is never treated as safe. Routes with complete weather are
  preferred over routes with gaps; a route with more than a quarter of its
  length unassessed is "insufficient" and is never recommended.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from enum import Enum

from trips.domain.types import AnalysisStatus, RiskLevel

# Above this share of unassessed route length, a route can't be recommended.
MAX_UNKNOWN_SHARE_FOR_PARTIAL = 0.25


@dataclass(frozen=True, slots=True)
class CheckpointRisk:
    represented_miles: float
    final_risk: RiskLevel | None  # None = weather unavailable


@dataclass(frozen=True, slots=True)
class RouteMetrics:
    total_miles: float
    severe_miles: float
    high_miles: float
    no_travel_miles: float
    unknown_miles: float
    known_miles: float
    average_risk: float | None  # distance-weighted over known miles

    @property
    def unknown_share(self) -> float:
        return self.unknown_miles / self.total_miles if self.total_miles else 1.0


def compute_metrics(checkpoints: Sequence[CheckpointRisk]) -> RouteMetrics:
    def miles_at(level: RiskLevel) -> float:
        return sum(c.represented_miles for c in checkpoints if c.final_risk == level)

    known = [c for c in checkpoints if c.final_risk is not None]
    known_miles = sum(c.represented_miles for c in known)
    weighted = sum(c.represented_miles * int(c.final_risk) for c in known if c.final_risk is not None)
    return RouteMetrics(
        total_miles=sum(c.represented_miles for c in checkpoints),
        severe_miles=miles_at(RiskLevel.SEVERE),
        high_miles=miles_at(RiskLevel.HIGH),
        no_travel_miles=miles_at(RiskLevel.NO_TRAVEL),
        unknown_miles=sum(c.represented_miles for c in checkpoints if c.final_risk is None),
        known_miles=known_miles,
        average_risk=weighted / known_miles if known_miles > 0 else None,
    )


def analysis_status(metrics: RouteMetrics) -> AnalysisStatus:
    """Status rules, checked in order; the first match wins."""
    if metrics.no_travel_miles > 0:
        return AnalysisStatus.BLOCKED
    if metrics.known_miles == 0 or metrics.unknown_share > MAX_UNKNOWN_SHARE_FOR_PARTIAL:
        return AnalysisStatus.INSUFFICIENT
    if metrics.unknown_miles > 0:
        return AnalysisStatus.PARTIAL
    return AnalysisStatus.COMPLETE


class RecommendationStatus(str, Enum):
    RECOMMENDED = "recommended"
    PROVISIONAL = "provisional"
    NO_SAFE_ROUTE = "no_safe_route"
    INSUFFICIENT_DATA = "insufficient_data"


@dataclass(frozen=True, slots=True)
class RouteCandidate:
    route_id: str
    name: str
    duration_seconds: float
    metrics: RouteMetrics

    @property
    def status(self) -> AnalysisStatus:
        return analysis_status(self.metrics)


@dataclass(frozen=True, slots=True)
class RankingEntry:
    route_id: str
    status: AnalysisStatus
    tier: int
    eligible: bool
    sort_key: tuple[float, ...]


@dataclass(frozen=True, slots=True)
class Recommendation:
    status: RecommendationStatus
    route_id: str | None
    explanation: str
    ranking: tuple[RankingEntry, ...]


_TIERS = {
    AnalysisStatus.COMPLETE: 0,
    AnalysisStatus.PARTIAL: 1,
    AnalysisStatus.BLOCKED: 2,
    AnalysisStatus.INSUFFICIENT: 3,
}


def _sort_key(route: RouteCandidate) -> tuple[float, ...]:
    m = route.metrics
    status = route.status
    if status in (AnalysisStatus.COMPLETE, AnalysisStatus.PARTIAL):
        # Rounded so floating-point noise can't decide a "tie".
        return (
            round(m.severe_miles, 2),
            round(m.high_miles, 2),
            round(m.average_risk or 0.0, 4),
            round(route.duration_seconds),
        )
    if status is AnalysisStatus.BLOCKED:
        return (
            round(m.no_travel_miles, 2),
            round(m.severe_miles, 2),
            round(m.high_miles, 2),
            round(route.duration_seconds),
        )
    return (round(m.unknown_miles, 2), round(route.duration_seconds))


def rank_routes(routes: Sequence[RouteCandidate]) -> list[RankingEntry]:
    entries = [
        RankingEntry(
            route_id=r.route_id,
            status=r.status,
            tier=_TIERS[r.status],
            eligible=r.status in (AnalysisStatus.COMPLETE, AnalysisStatus.PARTIAL),
            sort_key=_sort_key(r),
        )
        for r in routes
    ]
    return sorted(entries, key=lambda e: (e.tier, e.sort_key))


def recommend(routes: Sequence[RouteCandidate]) -> Recommendation:
    ranking = rank_routes(routes)
    by_id = {r.route_id: r for r in routes}
    exclusions = [_exclusion_reason(by_id[e.route_id]) for e in ranking if not e.eligible]

    eligible = [by_id[e.route_id] for e in ranking if e.eligible]
    if not eligible:
        all_blocked = all(r.status is AnalysisStatus.BLOCKED for r in routes)
        status = RecommendationStatus.NO_SAFE_ROUTE if all_blocked else RecommendationStatus.INSUFFICIENT_DATA
        headline = (
            "No safe route: every option crosses No Travel conditions."
            if all_blocked
            else "No route can be recommended: weather data could not be retrieved for enough of these routes."
        )
        return Recommendation(status, None, _join(headline, *exclusions), tuple(ranking))

    winner = eligible[0]
    others = eligible[1:]
    status = (
        RecommendationStatus.RECOMMENDED
        if winner.status is AnalysisStatus.COMPLETE
        else RecommendationStatus.PROVISIONAL
    )
    parts = []
    if status is RecommendationStatus.PROVISIONAL:
        parts.append(
            f"Provisional: based on partial weather data. {winner.metrics.unknown_miles:.1f} mi of "
            f"{winner.name} could not be assessed; re-check before departure."
        )
    parts.append(_why_winner(winner, others))
    parts.append(_time_tradeoff(winner, others))
    parts.extend(exclusions)
    return Recommendation(status, winner.route_id, _join(*parts), tuple(ranking))


def _why_winner(winner: RouteCandidate, others: Sequence[RouteCandidate]) -> str:
    if not others:
        return f"{winner.name} is the only eligible route."
    runner_up = others[0]
    w, r = winner.metrics, runner_up.metrics
    if round(w.severe_miles, 2) != round(r.severe_miles, 2):
        return (
            f"{winner.name} has the fewest Severe-risk miles "
            f"({w.severe_miles:.1f} vs {r.severe_miles:.1f} on {runner_up.name})."
        )
    if round(w.high_miles, 2) != round(r.high_miles, 2):
        return (
            f"Severe miles are tied ({w.severe_miles:.1f}); {winner.name} has fewer High-risk miles "
            f"({w.high_miles:.1f} vs {r.high_miles:.1f} on {runner_up.name})."
        )
    if round(w.average_risk or 0.0, 4) != round(r.average_risk or 0.0, 4):
        return (
            f"Severe and High miles are tied; {winner.name} has the lowest average risk "
            f"({w.average_risk or 0.0:.2f} vs {r.average_risk or 0.0:.2f} on {runner_up.name})."
        )
    return (
        f"Weather risk is tied with {runner_up.name}; {winner.name} is faster "
        f"({_duration(winner.duration_seconds)} vs {_duration(runner_up.duration_seconds)})."
    )


def _time_tradeoff(winner: RouteCandidate, others: Sequence[RouteCandidate]) -> str:
    faster = [o for o in others if o.duration_seconds < winner.duration_seconds - 60]
    if not faster:
        return ""
    fastest = min(faster, key=lambda o: o.duration_seconds)
    extra = _duration(winner.duration_seconds - fastest.duration_seconds)
    return f"It takes {extra} longer than {fastest.name}, but has a safer weather profile."


def _exclusion_reason(route: RouteCandidate) -> str:
    m = route.metrics
    if route.status is AnalysisStatus.BLOCKED:
        return f"{route.name} excluded: {m.no_travel_miles:.1f} mi of No Travel conditions."
    return f"{route.name} excluded: weather unavailable for {m.unknown_share:.0%} of the route."


def _duration(seconds: float) -> str:
    minutes = round(seconds / 60)
    hours, minutes = divmod(minutes, 60)
    return f"{hours} h {minutes:02d} min" if hours else f"{minutes} min"


def _join(*parts: str) -> str:
    return " ".join(p for p in parts if p)
