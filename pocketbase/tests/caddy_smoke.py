"""Exercise the public Caddy allowlist against a disposable loopback upstream."""
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
import argparse
import os
import socket
import subprocess
import tempfile
import threading
import time
from urllib.error import HTTPError
from urllib.request import Request, urlopen

DEPLOY = Path(__file__).resolve().parents[1] / "deploy"


class Upstream(BaseHTTPRequestHandler):
    def reply(self):
        self.send_response(204)
        self.send_header("X-Upstream-Path", self.path)
        self.end_headers()

    do_GET = do_POST = do_PATCH = do_DELETE = reply

    def log_message(self, *args):
        pass


def test(caddy):
    with tempfile.TemporaryDirectory() as wd, HTTPServer(("127.0.0.1", 0), Upstream) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            origin = f"http://127.0.0.1:{sock.getsockname()[1]}"
        config = (DEPLOY / "Caddyfile.example").read_text().replace("db.losmi.rs {", origin + " {\n\tbind 127.0.0.1")
        config = config.replace("127.0.0.1:8090", f"127.0.0.1:{server.server_port}")
        config = config.replace("/srv/buslogger-account", '"' + str(DEPLOY / "account") + '"')
        (Path(wd) / "Caddyfile").write_text("{\n\tadmin off\n\tpersist_config off\n}\n" + config)
        process = subprocess.Popen([caddy, "run", "--config", "Caddyfile"], cwd=wd,
                                   env={**os.environ, "XDG_DATA_HOME": wd, "XDG_CONFIG_HOME": wd})
        try:
            def check(method, path, expected=204):
                try:
                    reply = urlopen(Request(origin + path, method=method), timeout=3)
                except HTTPError as error:
                    reply = error
                with reply:
                    assert reply.status == expected, (method, path, reply.status, expected)
                    assert reply.headers.get("X-Upstream-Path") == (path if expected == 204 else None)
                    return reply.read()

            for _ in range(80):
                try:
                    check("GET", "/api/health")
                    break
                except OSError:
                    time.sleep(.05)
            else:
                raise RuntimeError("Caddy did not start")
            for path in ("realtime", "findmybus/catalog", "findmybus/catalog/manifest",
                         "findmybus/networks/belgrade/catalog/versions/belgrade-0123",
                         "findmybus/networks/novi_sad/capabilities", "findmybus/networks/belgrade/fleet",
                         "findmybus/history/test-id?page=2", "findmybus/public/profiles/demo",
                         "findmybus/public/profiles?networkId=all", "findmybus/public/profile"):
                check("GET", "/api/" + path)
            for path in ("realtime", "findmybus/sync", "findmybus/history/test/restore",
                         "findmybus/conflicts/test/resolve", "collections/users/records",
                         "collections/users/auth-with-password", "collections/users/auth-refresh",
                         "collections/users/request-verification", "collections/users/confirm-verification",
                         "collections/users/request-password-reset", "collections/users/confirm-password-reset"):
                check("POST", "/api/" + path)
            check("PATCH", "/api/findmybus/public/profile")
            for method, path in (("GET", "/_/assets/index.js"), ("GET", "/api/collections/users/records"),
                                 ("POST", "/api/collections/_superusers/auth-with-password"),
                                 ("POST", "/api/findmybus/catalog/import"), ("GET", "/api/findmybus/nearby/1"),
                                 ("POST", "/api/findmybus/networks/belgrade/catalog/activate"),
                                 ("GET", "/api/backups"), ("GET", "/api/findmybus/sync"),
                                 ("DELETE", "/api/findmybus/public/profile")):
                check(method, path, 404)
            assert check("GET", "/_/", 200) == (DEPLOY / "account/index.html").read_bytes()
            assert check("GET", "/_/confirm.js", 200) == (DEPLOY / "account/confirm.js").read_bytes()
            print("Caddy public routes, default deny and static account files passed")
        finally:
            process.terminate()
            process.wait(timeout=5)
            server.shutdown()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("caddy", type=Path)
    test(parser.parse_args().caddy.resolve(strict=True))
