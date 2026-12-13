import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest
import responses

from trips.errors import GeocodingUnavailable, ProviderError
from trips.providers.geocoding.photon import PhotonGeocoder
from trips.providers.http import HttpClient, UpstreamHttpError

PHOTON_URL = "https://photon.test/api/"


def feature(name, lon, lat, **props):
    return {"geometry": {"coordinates": [lon, lat]}, "properties": {"name": name, **props}}


@responses.activate
def test_photon_labels_dedupes_and_caches(http_client, dict_cache, no_wait_limiter):
    responses.get(
        PHOTON_URL,
        json={
            "features": [
                feature("Dallas", -96.79, 32.77, state="Texas", country="United States"),
                feature("Dallas", -96.79, 32.77, state="Texas", country="United States"),
                feature("Dallas", -84.79, 33.92, state="Georgia", country="United States"),
                {"geometry": {}},
            ]
        },
    )
    geocoder = PhotonGeocoder(http_client, PHOTON_URL, dict_cache, no_wait_limiter)
    places = geocoder.search("  Dallas ")
    assert [p.label for p in places] == ["Dallas, Texas, United States", "Dallas, Georgia, United States"]
    assert places[0].lat == 32.77
    geocoder.search("dallas")
    assert len(responses.calls) == 1


@responses.activate
def test_photon_errors_are_reported_as_unavailable(http_client, dict_cache, no_wait_limiter):
    responses.get(PHOTON_URL, status=500)
    with pytest.raises(GeocodingUnavailable):
        PhotonGeocoder(http_client, PHOTON_URL, dict_cache, no_wait_limiter).search("Dallas")


class _ScriptedHandler(BaseHTTPRequestHandler):
    """Serves the next status from the server's script for every request."""

    def do_GET(self):
        status = self.server.script.pop(0) if self.server.script else 200
        self.server.hits += 1
        body = json.dumps({"ok": status == 200}).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


@pytest.fixture
def scripted_server():
    server = ThreadingHTTPServer(("127.0.0.1", 0), _ScriptedHandler)
    server.script, server.hits = [], 0
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    yield server
    server.shutdown()


def client():
    return HttpClient("test/1.0", connect_timeout=2, read_timeout=2, max_retries=2, backoff_factor=0)


def url(server):
    return f"http://127.0.0.1:{server.server_address[1]}/"


def test_transient_5xx_is_retried_then_succeeds(scripted_server):
    scripted_server.script = [503, 502]
    assert client().request_json("GET", url(scripted_server), service="test") == {"ok": True}
    assert scripted_server.hits == 3


def test_429_retried_then_surfaced_when_persistent(scripted_server):
    scripted_server.script = [429, 429, 429, 429]
    with pytest.raises(UpstreamHttpError) as excinfo:
        client().request_json("GET", url(scripted_server), service="test")
    assert excinfo.value.status_code == 429
    assert scripted_server.hits == 3  # first try + 2 retries, then give up


def test_client_errors_are_not_retried(scripted_server):
    scripted_server.script = [400]
    with pytest.raises(UpstreamHttpError):
        client().request_json("GET", url(scripted_server), service="test")
    assert scripted_server.hits == 1


def test_unreachable_host_is_a_provider_error():
    with pytest.raises(ProviderError):
        HttpClient("t", connect_timeout=0.5, read_timeout=0.5, max_retries=0).request_json(
            "GET", "http://127.0.0.1:9/", service="test"
        )
