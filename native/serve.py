"""VoxelFold local inference launcher. No static directory, uploads or disk cache."""
from __future__ import annotations

import argparse
import hmac
import json
import math
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import secrets
import threading
import webbrowser

import numpy as np

PAGE = Path(__file__).resolve().parents[1] / "index.html"
MARKER = "const nativeToken = '';"
MAX_BYTES = 320 * 1024**2
BINARY = "application/octet-stream"
HOST = "127.0.0.1"


class RequestError(Exception):
    def __init__(self, status: int):
        self.status = status


def prepare_page(page: str, token: str) -> bytes:
    """Enable just the same-origin bridge in this in-memory copy."""
    if page.count(MARKER) != 1 or page.count("connect-src 'none'") != 1:
        raise ValueError("Rebuild the matching VoxelFold index.html first.")
    # A no-referrer policy can replace the Origin on a same-origin POST with
    # "null". Keep the strict Origin check and permit only local referrers.
    return (page.replace(MARKER, f"const nativeToken = '{token}';")
            .replace('name="referrer" content="no-referrer"',
                     'name="referrer" content="same-origin"')
            .replace("connect-src 'none'", "connect-src 'self'").encode("utf-8"))


def parse_grid(header: str, length: int):
    """The JSON matrix has rows in LPS, columns for native voxel steps in mm."""
    if len(header) > 1024:
        raise RequestError(400)
    try:
        grid = json.loads(header)
    except (ValueError, RecursionError):
        raise RequestError(400) from None
    if not isinstance(grid, dict) or set(grid) != {"dims", "matrix"}:
        raise RequestError(400)
    dims, rows = grid["dims"], grid["matrix"]
    if (not isinstance(dims, list) or len(dims) != 3
            or any(type(n) is not int or not 3 <= n <= 2048 for n in dims)):
        raise RequestError(400)
    if 4 * math.prod(dims) > MAX_BYTES or length > MAX_BYTES:
        raise RequestError(413)
    if 4 * math.prod(dims) != length:
        raise RequestError(400)
    if (not isinstance(rows, list) or len(rows) != 3
            or any(not isinstance(row, list) or len(row) != 3 for row in rows)
            or any(type(t) not in (int, float) or not -20 <= t <= 20
                   for row in rows for t in row)):
        raise RequestError(400)
    matrix = np.asarray(rows, dtype=np.float64)
    spacing = np.linalg.norm(matrix, axis=0)
    # Bound the potential isotropic grid as well as the submitted byte count.
    if np.any(spacing < .1) or np.any(spacing > 10.001) or np.any(spacing * dims > 512):
        raise RequestError(400)
    axes = matrix / spacing
    if np.max(np.abs(axes.T @ axes - np.eye(3))) > .003:
        raise RequestError(400)
    return tuple(reversed(dims)), matrix


def one(headers, name, default=None):
    values = headers.get_all(name, [])
    if not values:
        return default
    if len(values) != 1:
        raise RequestError(400)
    return values[0]


def authorize(handler):
    """Authenticate before reading a scan, including on persistent browser sockets."""
    headers, server = handler.headers, handler.server
    if (handler.client_address[0] != HOST or one(headers, "Host") != server.authority
            or one(headers, "Origin", server.origin if handler.command == "GET" else None)
            != server.origin):
        raise RequestError(403)
    if any(h in headers for h in ("Transfer-Encoding", "Content-Encoding", "Expect")):
        raise RequestError(400)
    if handler.command == "POST":
        token = one(headers, "X-VoxelFold", "")
        if not token.isascii() or not hmac.compare_digest(token, server.token):
            raise RequestError(403)
        if one(headers, "Content-Type") != BINARY:
            raise RequestError(415)
        length = one(headers, "Content-Length")
        if length is None:
            raise RequestError(411)
        if not length.isascii() or not length.isdecimal() or len(length) > 10:
            raise RequestError(400)
        return parse_grid(one(headers, "X-Grid", ""), int(length))
    if one(headers, "Content-Length", "0") != "0":
        raise RequestError(400)


def receive(stream, shape):
    volume = np.empty(shape, dtype="<f4")
    remaining = memoryview(volume).cast("B")
    while remaining:
        n = stream.readinto(remaining)
        if not n:
            raise RequestError(400)
        remaining = remaining[n:]
    flat = volume.ravel()
    for start in range(0, flat.size, 1 << 20):
        if not np.isfinite(flat[start:start + (1 << 20)]).all():
            raise RequestError(400)
    return volume


def show_progress(*_args, **_kwargs):
    # Engine messages and raw exceptions may contain paths. Do not relay them.
    print("Local segmentation in progress.", flush=True)


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.0"
    timeout = 30

    def log_message(self, *_args):
        pass

    def send_error(self, code, message=None, explain=None):
        self.reply(code)

    def reply(self, status, data=b"", content_type=BINARY):
        self.close_connection = True
        self.send_response_only(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Connection", "close")
        self.send_header("Referrer-Policy", "same-origin")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("Content-Security-Policy", "frame-ancestors 'none'")
        self.end_headers()
        if data:
            self.wfile.write(data)

    def do_GET(self):
        try:
            authorize(self)
            if self.path not in ("/", "/index.html"):
                raise RequestError(404)
            self.reply(200, self.server.page, "text/html; charset=utf-8")
        except RequestError as error:
            self.reply(error.status)

    def do_POST(self):
        try:
            if self.path != "/segment":
                raise RequestError(404)
            shape, matrix = authorize(self)
            if not self.server.busy.acquire(blocking=False):
                raise RequestError(409)
            try:
                volume = receive(self.rfile, shape)
                try:
                    labels = self.server.predict(volume, matrix, self.server.model,
                                                 progress=show_progress)
                    if (not isinstance(labels, np.ndarray) or labels.shape != shape
                            or labels.dtype != np.uint8 or not labels.any()):
                        raise ValueError("Invalid label volume.")
                    body = memoryview(np.ascontiguousarray(labels)).cast("B")
                except Exception:
                    raise RequestError(422) from None
                self.reply(200, body)
            finally:
                self.server.busy.release()
        except RequestError as error:
            self.reply(error.status)


class LocalServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = False

    def __init__(self, port, model, predict, html):
        self.token = secrets.token_hex(32)
        self.page = prepare_page(html, self.token)
        self.model = model
        self.predict = predict
        self.busy = threading.Lock()
        super().__init__((HOST, port), Handler)
        self.authority = f"{HOST}:{self.server_port}"
        self.origin = f"http://{self.authority}"

    def handle_error(self, request, client_address):
        # Do not print request details when clients cancel a long inference.
        pass


def main():
    parser = argparse.ArgumentParser(description="Run VoxelFold on the IPv4 loopback interface.")
    parser.add_argument("--model", type=Path, required=True, help="Path to local model weights")
    parser.add_argument("--port", type=int, default=0, help="Loopback TCP port (default: automatic)")
    parser.add_argument("--no-browser", action="store_true", help="Print the local URL only")
    args = parser.parse_args()
    if args.port and not 1024 <= args.port <= 65535:
        parser.error("Choose port 0 or an unprivileged TCP port.")
    model = args.model.expanduser().resolve()
    if not model.is_file() or not model.stat().st_size:
        parser.error("Provide a readable, non-empty local model file.")
    if __package__:
        from .engine import predict
    else:
        from engine import predict
    try:
        with LocalServer(args.port, model, predict, PAGE.read_text(encoding="utf-8")) as server:
            url = server.origin + "/"
            print(f"Open {url} in a local browser. Press Ctrl+C here to stop.", flush=True)
            if not args.no_browser:
                threading.Thread(target=webbrowser.open, args=(url,), daemon=True).start()
            server.serve_forever()
    except KeyboardInterrupt:
        print("VoxelFold stopped.")
    except OSError:
        parser.error("Cannot read the viewer or bind the local port. Check files and permissions.")
    except ValueError as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
