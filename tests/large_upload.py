"""Measure resource use during a large streaming upload or 1080p conversion."""

import argparse
import http.client
import json
import os
from pathlib import Path
import struct
import subprocess
import tempfile
import threading
import time

HOST = "127.0.0.1"
PORT = 18081
ORIGIN = f"http://{HOST}:{PORT}"


def request(method, path, data=None, cookie=None, length=None):
    headers = {"Origin": ORIGIN}
    if cookie:
        headers["Cookie"] = cookie
    if isinstance(data, dict):
        data = json.dumps(data).encode()
        headers["Content-Type"] = "application/json"
    if length is not None:
        headers["Content-Length"] = str(length)
    connection = http.client.HTTPConnection(HOST, PORT, timeout=180)
    try:
        connection.request(method, "/api/v1" + path, data, headers)
        response = connection.getresponse()
        payload = response.read()
        return response.status, dict(response.getheaders()), json.loads(payload) if payload else None
    finally:
        connection.close()


def resources(pid):
    # Include FFmpeg and FFprobe in the server's resource footprint.
    output = subprocess.check_output(["ps", "-axo", "pid=,ppid=,rss=,%cpu="], text=True)
    processes = [line.split() for line in output.splitlines()]
    family = {pid}
    while True:
        children = {int(row[0]) for row in processes if int(row[1]) in family}
        if children <= family:
            break
        family.update(children)
    rows = [row for row in processes if int(row[0]) in family]
    return sum(int(row[2]) for row in rows) / 1024, sum(float(row[3]) for row in rows)


def sample_resources(pid, stop, samples):
    while not stop.is_set():
        samples.append(resources(pid))
        stop.wait(0.2)


def fixture(path, transcode):
    if transcode:
        subprocess.run([
            "ffmpeg", "-v", "error", "-y", "-f", "lavfi",
            "-i", "testsrc2=size=1920x1080:rate=24", "-t", "12",
            "-c:v", "mpeg4", "-b:v", "4M", "-threads", "1", str(path),
        ], check=True)
        return path.stat().st_size
    subprocess.run([
        "ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=320x180:rate=24",
        "-t", "3", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-threads", "2",
        "-movflags", "+faststart", str(path),
    ], check=True)
    # An MP4 free box is valid padding. The original file is sparse until streamed.
    padding = 1024 ** 3
    original_size = path.stat().st_size
    with path.open("ab") as file:
        file.write(struct.pack(">I4s", padding, b"free"))
        file.flush()
        file.truncate(original_size + padding)
    return path.stat().st_size


def check(binary, transcode):
    with tempfile.TemporaryDirectory(prefix="moviedate-large-") as temp:
        root = Path(temp)
        source = root / "fixture.mp4"
        size = fixture(source, transcode)
        server = subprocess.Popen(
            [str(binary)],
            env={
                **os.environ,
                "MOVIEDATE_BIND": f"{HOST}:{PORT}",
                "MOVIEDATE_ORIGIN": ORIGIN,
                "MOVIEDATE_DATA": str(root / "data"),
                "MOVIEDATE_REGISTRATION_CODE": "",
                "MOVIEDATE_WORKERS": "1",
            },
        )
        try:
            for _ in range(100):
                try:
                    if request("GET", "/health")[0] == 200:
                        break
                except OSError:
                    time.sleep(0.2)
            else:
                raise RuntimeError("Test server did not start")
            status, headers, _ = request("POST", "/auth/register", {
                "name": "Large-test", "password": "MovieDateTest123",
            })
            assert status == 200, status
            cookie = headers.get("set-cookie", headers.get("Set-Cookie")).split(";")[0]
            status, _, job = request("POST", "/media/uploads", {
                "title": "Synthetic padded movie", "size": size,
            }, cookie)
            assert status == 201, status

            samples = [resources(server.pid)]
            stop = threading.Event()
            monitor = threading.Thread(target=sample_resources, args=(server.pid, stop, samples))
            monitor.start()
            start = time.monotonic()
            try:
                with source.open("rb") as body:
                    status, _, result = request("PUT", f"/jobs/{job['id']}/upload", body, cookie, size)
                assert status == 200 and result["stage"] == "ready", result
            finally:
                stop.set()
                monitor.join()
            elapsed = time.monotonic() - start
            print(f"Imported {size:,} bytes in {elapsed:.2f} s")
            peak = max(sample[0] for sample in samples)
            print(f"Server and subprocesses RSS: initial {samples[0][0]:.1f} MiB, sampled peak {peak:.1f} MiB")
            print(f"Sampled peak CPU usage: {max(sample[1] for sample in samples):.1f}%")
            assert peak < 410, "Resource budget exceeded"
            if not transcode:
                assert peak - samples[0][0] < 128, "Unexpectedly large memory growth"
        finally:
            server.terminate()
            try:
                server.wait(timeout=10)
            except subprocess.TimeoutExpired:
                server.kill()
                server.wait()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--binary", default="target/release/moviedate", type=Path)
    parser.add_argument("--transcode", action="store_true", help="Test a 1080p source that needs conversion")
    args = parser.parse_args()
    check(args.binary.resolve(), args.transcode)
