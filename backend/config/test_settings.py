"""Settings for the test suite: local defaults, generous throttles."""

import os

os.environ.setdefault("DJANGO_DEBUG", "true")
os.environ.setdefault("PLAN_THROTTLE_RATE", "1000/min")
os.environ.setdefault("GEOCODE_THROTTLE_RATE", "1000/min")

from config.settings import *  # noqa: F403
