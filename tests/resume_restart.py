"""Verify that a partial resumable movie survives a real server restart."""
import http.client
import json
import os
from pathlib import Path
import struct
import subprocess
import tempfile
import time

HOST, PORT = "127.0.0.1", 18082
ORIGIN = f"http://{HOST}:{PORT}"
CHUNK = 4 * 1024 * 1024


def request(method, path, data=None, cookie=None, offset=None):
    headers = {"Origin": ORIGIN}
    if cookie:
        headers["Cookie"] = cookie
    if isinstance(data, dict):
        headers["Content-Type"] = "application/json"
        data = json.dumps(data).encode()
    if offset is not None:
        headers.update({"Upload-Offset": str(offset), "Upload-Length": str(len(data))})
    conn = http.client.HTTPConnection(HOST, PORT, timeout=90)
    try:
        conn.request(method, "/api/v1" + path, data, headers)
        response = conn.getresponse()
        body = response.read()
        return response.status, dict(response.getheaders()), json.loads(body) if body else None
    finally:
        conn.close()


def start(binary, data):
    env = {**os.environ, "MOVIEDATE_BIND": f"{HOST}:{PORT}", "MOVIEDATE_ORIGIN": ORIGIN,
           "MOVIEDATE_DATA": str(data), "MOVIEDATE_REGISTRATION_CODE": "", "MOVIEDATE_WORKERS": "1"}
    process = subprocess.Popen([str(binary)], env=env)
    for _ in range(100):
        try:
            if request("GET", "/health")[0] == 200:
                return process
        except OSError:
            time.sleep(.1)
    stop(process)
    raise RuntimeError("Server did not start")


def stop(process):
    process.terminate()
    try:
        process.wait(timeout=10)
    except subprocess.TimeoutExpired:
        process.kill()
        process.wait()


def main():
    binary = Path("target/release/moviedate").resolve()
    with tempfile.TemporaryDirectory(prefix="moviedate-resume-") as directory:
        root = Path(directory)
        movie = root / "resume.mp4"
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=320x180:rate=24", "-t", "3", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-threads", "1", str(movie)], check=True)
        with movie.open("ab") as out:
            out.write(struct.pack(">I4s", 9 * 1024 * 1024, b"free"))
            out.write(bytes(9 * 1024 * 1024 - 8))
        size = movie.stat().st_size
        process = start(binary, root / "data")
        try:
            status, headers, _ = request("POST", "/auth/register", {"name": "Resume restart", "password": "MovieDateTest123"})
            assert status == 200
            cookie = headers.get("set-cookie", headers.get("Set-Cookie")).split(";")[0]
            status, _, job = request("POST", "/media/uploads", {"title": movie.name, "size": size, "resumable": True}, cookie)
            assert status == 201
            path = f"/jobs/{job['id']}/upload"
            with movie.open("rb") as body:
                status, _, partial = request("PATCH", path, body.read(CHUNK), cookie, 0)
            assert status == 200 and partial["received"] == CHUNK
        finally:
            stop(process)
        process = start(binary, root / "data")
        try:
            _, _, resumed = request("GET", f"/jobs/{job['id']}", cookie=cookie)
            assert resumed["stage"] == "receiving" and resumed["received"] == CHUNK, resumed
            with movie.open("rb") as body:
                body.seek(CHUNK)
                offset = CHUNK
                while chunk := body.read(CHUNK):
                    status, _, result = request("PATCH", path, chunk, cookie, offset)
                    offset += len(chunk)
                    assert status == 200 and result["received"] == offset, result
            status, _, result = request("POST", f"/jobs/{job['id']}/complete", {}, cookie)
            assert status == 200 and result["stage"] == "ready", result
            print(f"Resumed {size:,} bytes after server restart at offset {CHUNK:,}; movie ready.")
        finally:
            stop(process)


if __name__ == "__main__":
    main()
