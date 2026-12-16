#!/usr/bin/env python3
"""Stage and verify a pinned Belgrade selector, or activate a verified version."""
import argparse
import getpass
import hashlib
import http.client
import json
import os
from pathlib import Path
import re
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[2]
BASE = "/api/findmybus/networks/belgrade/catalog"


def publish(url, token, activate=None):
    host = urlsplit(url)
    if host.path not in ("", "/") or host.username or host.query or host.fragment or not host.hostname:
        raise ValueError("Pass the origin of the PocketBase server")
    local = host.hostname in ("localhost", "127.0.0.1", "::1")
    if host.scheme != "https" and not (local and host.scheme == "http"):
        raise ValueError("Use HTTPS outside loopback")
    if not token:
        raise ValueError("Missing superuser token")

    def request(path, body=None):
        # No redirects. Public verification never sends credentials.
        client = http.client.HTTPSConnection if host.scheme == "https" else http.client.HTTPConnection
        conn = client(host.hostname, host.port, timeout=120)
        try:
            if body is None:
                conn.request("GET", BASE + path)
            else:
                conn.request("POST", BASE + path, json.dumps(body, ensure_ascii=False).encode(),
                             {"Content-Type": "application/json", "Authorization": token})
            response = conn.getresponse()
            content = response.read()
            if response.status != 200:
                raise RuntimeError(f"{path} returned HTTP {response.status}")
            return content
        finally:
            conn.close()

    if activate is None:
        web = ROOT / "web" if (ROOT / "web/public/network").is_dir() else ROOT
        selector = (web / "public/network/belgrade/stations.json").read_bytes()
        report = json.loads((ROOT / "transit/belgrade/report.json").read_text())
        version = report["version"]
        digest = report["files"]["stations.json"]["sha256"]
        if hashlib.sha256(selector).hexdigest() != digest or json.loads(selector)["version"] != version:
            raise ValueError("Rebuild and review the selector and release report together")
        staged = json.loads(request("/import", {"catalogJson": selector.decode(), "activate": False}))
        if staged["sha256"] != digest or staged["activated"] or request("/versions/" + version) != selector:
            raise RuntimeError("Staged snapshot verification failed")
        return staged

    if not re.fullmatch("belgrade-[a-f0-9]{24}", activate):
        raise ValueError("Expected a pinned Belgrade version")
    pinned = request("/versions/" + activate)
    catalog = json.loads(pinned)
    if catalog["networkId"] != "belgrade" or catalog["version"] != activate:
        raise RuntimeError("Pinned selector does not match the requested network and version")
    request("/activate", {"version": activate})
    manifest = json.loads(request("/manifest"))
    if manifest["version"] != activate or manifest["sha256"] != hashlib.sha256(pinned).hexdigest():
        raise RuntimeError("Check the active catalog immediately. Post-activation verification failed.")
    return manifest


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", required=True)
    parser.add_argument("--activate", metavar="VERSION", help="Activate an already staged version, including a rollback")
    args = parser.parse_args()
    secret = os.getenv("PB_SUPERUSER_TOKEN") or getpass.getpass("PocketBase superuser token: ")
    print(json.dumps(publish(args.url, secret, args.activate), indent=2, ensure_ascii=False))
