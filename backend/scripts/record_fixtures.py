"""Record real provider responses used as deterministic test fixtures.

Run from backend/:  python scripts/record_fixtures.py
Respects Valhalla's 1 request/second policy. Fixtures are test data only.
"""

import json
import time
from pathlib import Path

import requests

FIXTURES = Path(__file__).resolve().parent.parent / "tests" / "fixtures"
USER_AGENT = "weather-aware-truck-routing/1.0 (+https://github.com/Mustehsan-Codes/weather-aware-truck-routing)"
CITY_PAIRS = {
    "dallas_houston": ((32.7767, -96.7970), (29.7604, -95.3698)),
    "chicago_denver": ((41.8781, -87.6298), (39.7392, -104.9903)),
    "losangeles_sanfrancisco": ((34.0522, -118.2437), (37.7749, -122.4194)),
}
# Fields not used by the app are dropped to keep fixtures small.
DROPPED_MANEUVER_FIELDS = {
    "instruction",
    "verbal_pre_transition_instruction",
    "verbal_post_transition_instruction",
    "verbal_transition_alert_instruction",
    "verbal_succinct_transition_instruction",
    "verbal_multi_cue",
    "sign",
    "travel_mode",
    "travel_type",
    "cost",
}


def trim(trip: dict) -> dict:
    for leg in trip["legs"]:
        leg["maneuvers"] = [{k: v for k, v in m.items() if k not in DROPPED_MANEUVER_FIELDS} for m in leg["maneuvers"]]
    return trip


def main() -> None:
    session = requests.Session()
    session.headers["User-Agent"] = USER_AGENT
    for name, (origin, destination) in CITY_PAIRS.items():
        body = {
            "locations": [{"lat": origin[0], "lon": origin[1]}, {"lat": destination[0], "lon": destination[1]}],
            "costing": "truck",
            "costing_options": {"truck": {"weight": 29.48}},
            "units": "miles",
            "directions_type": "maneuvers",
            "language": "en-US",
            "alternates": 2,
        }
        data = session.post("https://valhalla1.openstreetmap.de/route", json=body, timeout=60).json()
        trim(data["trip"])
        for alternate in data.get("alternates", []):
            trim(alternate["trip"])
        (FIXTURES / f"valhalla_{name}.json").write_text(json.dumps(data, separators=(",", ":")))
        print(name, 1 + len(data.get("alternates", [])), "route(s)")
        time.sleep(1.2)

    params = {
        "latitude": "32.80,31.50",
        "longitude": "-96.80,-96.20",
        "hourly": "wind_speed_10m,rain,showers,snowfall",
        "wind_speed_unit": "mph",
        "precipitation_unit": "inch",
        "timezone": "UTC",
        "forecast_days": 16,
    }
    data = session.get("https://api.open-meteo.com/v1/forecast", params=params, timeout=60).json()
    (FIXTURES / "open_meteo_two_locations.json").write_text(json.dumps(data, separators=(",", ":")))
    print("open-meteo", len(data), "locations,", len(data[0]["hourly"]["time"]), "hours")


if __name__ == "__main__":
    main()
