"""Weather risk classification from the assessment's thresholds and load rules.

Boundary policy: the brief's table shares edge values between columns
(e.g. rain "0.10-0.25" and "0.25-0.50"). Each band therefore starts at its
lower value inclusively, so a shared edge always falls into the more severe
band. The two exceptions are written in the brief as strict: rain is only
"No Travel" above 1.00 in/hr and snow above 3.0 in/hr, so exactly 1.00 and
3.0 stay Severe. Wind bands are continuous: [25, 35) is Moderate, and so on.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from trips.domain.types import RiskLevel, WeatherSample


@dataclass(frozen=True, slots=True)
class Band:
    threshold: float
    level: RiskLevel
    inclusive: bool = True

    def contains(self, value: float) -> bool:
        return value >= self.threshold if self.inclusive else value > self.threshold


# Ordered from most to least severe; the first matching band wins.
WIND_BANDS_MPH = (
    Band(55, RiskLevel.NO_TRAVEL),
    Band(45, RiskLevel.SEVERE),
    Band(35, RiskLevel.HIGH),
    Band(25, RiskLevel.MODERATE),
)
RAIN_BANDS_IN_HR = (
    Band(1.00, RiskLevel.NO_TRAVEL, inclusive=False),
    Band(0.50, RiskLevel.SEVERE),
    Band(0.25, RiskLevel.HIGH),
    Band(0.10, RiskLevel.MODERATE),
)
SNOW_BANDS_IN_HR = (
    Band(3.0, RiskLevel.NO_TRAVEL, inclusive=False),
    Band(2.0, RiskLevel.SEVERE),
    Band(1.0, RiskLevel.HIGH),
    Band(0.5, RiskLevel.MODERATE),
)

# Load rules (payload weight as entered by the user, strict "greater than").
HEAVY_LOAD_NO_TRAVEL_LB = 30_000
HEAVY_LOAD_SEVERE_LB = 40_000
SEVERE_WIND_MPH = 45
HIGH_WIND_MPH = 35
NO_TRAVEL_WIND_MPH = 55


def _classify(value: float, bands: tuple[Band, ...]) -> RiskLevel:
    for band in bands:
        if band.contains(value):
            return band.level
    return RiskLevel.LOW


def classify_wind(wind_mph: float) -> RiskLevel:
    return _classify(wind_mph, WIND_BANDS_MPH)


def classify_rain(rain_in_hr: float) -> RiskLevel:
    return _classify(rain_in_hr, RAIN_BANDS_IN_HR)


def classify_snow(snow_in_hr: float) -> RiskLevel:
    return _classify(snow_in_hr, SNOW_BANDS_IN_HR)


def apply_load_rules(wind_mph: float, payload_lb: float) -> tuple[RiskLevel, str | None]:
    """Return the load-adjusted wind risk and the rule that changed it, if any."""
    base = classify_wind(wind_mph)
    if wind_mph >= NO_TRAVEL_WIND_MPH:
        return base, None  # already No Travel for any load
    if wind_mph >= SEVERE_WIND_MPH and payload_lb > HEAVY_LOAD_NO_TRAVEL_LB:
        return RiskLevel.NO_TRAVEL, "Wind 45–54 mph with a load over 30,000 lb is No Travel"
    if wind_mph >= HIGH_WIND_MPH and payload_lb > HEAVY_LOAD_SEVERE_LB:
        return RiskLevel.SEVERE, "Wind 35–44 mph with a load over 40,000 lb is Severe"
    return base, None


@dataclass(frozen=True, slots=True)
class RiskAssessment:
    wind_risk: RiskLevel
    rain_risk: RiskLevel
    snow_risk: RiskLevel
    load_adjusted_wind_risk: RiskLevel
    load_rule_applied: str | None
    final_risk: RiskLevel
    reasons: tuple[str, ...] = field(default_factory=tuple)


def assess_weather(sample: WeatherSample, payload_lb: float) -> RiskAssessment:
    wind_risk = classify_wind(sample.wind_mph)
    rain_risk = classify_rain(sample.rain_in_hr)
    snow_risk = classify_snow(sample.snow_in_hr)
    adjusted_wind, load_rule = apply_load_rules(sample.wind_mph, payload_lb)
    final = max(adjusted_wind, rain_risk, snow_risk)

    reasons = [
        f"Wind {sample.wind_mph:.1f} mph: {_label(wind_risk)}",
        f"Rain {sample.rain_in_hr:.2f} in/hr: {_label(rain_risk)}",
        f"Snow {sample.snow_in_hr:.2f} in/hr: {_label(snow_risk)}",
    ]
    if load_rule:
        reasons.append(load_rule)

    return RiskAssessment(
        wind_risk=wind_risk,
        rain_risk=rain_risk,
        snow_risk=snow_risk,
        load_adjusted_wind_risk=adjusted_wind,
        load_rule_applied=load_rule,
        final_risk=final,
        reasons=tuple(reasons),
    )


def _label(level: RiskLevel) -> str:
    return level.name.replace("_", " ").title()
