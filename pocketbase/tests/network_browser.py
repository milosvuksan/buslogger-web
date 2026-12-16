"""Run the production web build against a disposable, loopback-only PocketBase."""
import argparse
import os
from pathlib import Path
import secrets
import subprocess
import tempfile
import time
from urllib.request import urlopen

from smoke import request


def ready(server, url):
    for _ in range(100):
        if server.poll() is not None:
            raise RuntimeError(f"Test server exited on startup at {url}")
        try:
            with urlopen(url, timeout=2) as response:
                if response.status == 200:
                    return
        except OSError:
            time.sleep(0.1)
    raise RuntimeError(f"Test server did not start at {url}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("binary", type=Path)
    parser.add_argument("--export-dir", required=True, type=Path)
    parser.add_argument("--web", type=Path, default=Path(__file__).resolve().parents[2])
    args = parser.parse_args()
    binary = args.binary.resolve()
    base = args.export_dir.resolve() / "pocketbase"
    origin = "http://127.0.0.1:18091"
    password = secrets.token_urlsafe(24)
    # This value is a CLI argument, so avoid a possible leading dash.
    admin_password = secrets.token_hex(24)
    with tempfile.TemporaryDirectory() as wd:
        common = [f"--dir={wd}/pb_data", f"--hooksDir={base}/pb_hooks", f"--migrationsDir={base}/pb_migrations"]
        subprocess.run([binary, "migrate", "up", *common], cwd=wd, stdout=subprocess.DEVNULL, check=True)
        subprocess.run([binary, "superuser", "upsert", "admin@example.com", admin_password, common[0]],
                       cwd=wd, stdout=subprocess.DEVNULL, check=True)
        pb = subprocess.Popen([binary, "serve", "--http=127.0.0.1:18091", *common], cwd=wd, stdout=subprocess.DEVNULL)
        try:
            ready(pb, origin + "/api/health")
            user = request("POST", "/api/collections/users/records", {
                "email": "user@example.com", "password": password, "passwordConfirm": password, "display_name": "Demo", "logDetail": "minimum"})
            admin = request("POST", "/api/collections/_superusers/auth-with-password", {
                "identity": "admin@example.com", "password": admin_password})
            request("PATCH", f"/api/collections/users/records/{user['id']}", {"verified": True}, admin["token"])
            # This record is absent from the bundled files. Its appearance in the
            # production browser proves the server is the source of live suggestions.
            size = request("POST", "/api/collections/fleet_sizes/records", {
                "network_id": "novi_sad", "label": "Test size"}, admin["token"])
            request("POST", "/api/collections/fleet_models/records", {
                "network_id": "novi_sad", "model": "Server fixture", "mode": "bus",
                "status": "preset", "vehicle_size": size["id"]}, admin["token"])
            web = subprocess.Popen(["node", "node_modules/next/dist/bin/next", "start",
                                    "--hostname", "127.0.0.1", "--port", "3218"],
                                   cwd=args.web, env={**os.environ, "POCKETBASE_URL": origin})
            try:
                ready(web, "http://127.0.0.1:3218")
                subprocess.run(["node", Path(__file__).with_suffix(".cjs").resolve()],
                               env={**os.environ, "TEST_PASSWORD": password}, check=True)
            finally:
                web.terminate()
                web.wait()
        finally:
            pb.terminate()
            pb.wait()


if __name__ == "__main__":
    main()
