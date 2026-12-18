"""In-memory HTTP tests for the loopback API. No sockets or real MRI data."""
import io
import json
from pathlib import Path
import sys
import unittest
from contextlib import redirect_stderr, redirect_stdout
from unittest.mock import patch

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "native"))
import serve

GRID = {"dims": [5, 3, 4], "matrix": [[0, -.8, 0], [.6, 0, 0], [0, 0, -2]]}
VOLUME = np.arange(60, dtype="<f4").reshape(4, 3, 5)
PAYLOAD = VOLUME.tobytes()
HTML = """<meta content="connect-src 'none'"><meta name="referrer" content="no-referrer">
<script>const nativeToken = '';</script>"""


class Stream:
    def __init__(self, request):
        self.input = io.BytesIO(request)
        self.response = io.BytesIO()

    def makefile(self, *args):
        return self.input

    def settimeout(self, timeout):
        pass

    def sendall(self, data):
        self.response.write(data)


class LauncherTests(unittest.TestCase):
    def test_built_page(self):
        original = serve.PAGE.read_text(encoding="utf-8")
        page = serve.prepare_page(original, "synthetic-token")
        self.assertEqual(page.count(b"const nativeToken = 'synthetic-token';"), 1)
        self.assertIn(b"connect-src 'self'", page)
        self.assertNotIn(b"connect-src 'none'", page)
        self.assertIn(b'name="referrer" content="same-origin"', page)
        self.assertEqual(serve.PAGE.read_text(encoding="utf-8"), original)

    def setUp(self):
        self.calls = []

        def fake(volume, matrix, model, progress):
            self.calls.append((volume, matrix, model))
            progress("DO_NOT_LOG_PRIVATE_VALUE")
            return (volume % 3 + 1).astype(np.uint8)

        def fake_init(server, address, handler):
            self.assertEqual(address, ("127.0.0.1", 0))
            self.assertIs(handler, serve.Handler)
            server.server_port = 31000
        with patch.object(serve.ThreadingHTTPServer, "__init__", fake_init):
            self.server = serve.LocalServer(0, "local-model", fake, HTML)
            self.assertNotEqual(serve.LocalServer(0, "local-model", fake, HTML).token,
                                self.server.token)
        self.headers = {
            "Host": "127.0.0.1:31000", "Origin": "http://127.0.0.1:31000",
            "X-VoxelFold": self.server.token, "Content-Type": "application/octet-stream",
            "Content-Length": str(len(PAYLOAD)), "X-Grid": json.dumps(GRID),
        }

    def request(self, status, method="POST", path="/segment", payload=PAYLOAD, overrides=None,
                client="127.0.0.1", extras=""):
        headers = self.headers.copy() if method == "POST" else {"Host": self.server.authority}
        headers.update(overrides or {})
        text = f"{method} {path} HTTP/1.1\r\n"
        text += "".join(f"{k}: {v}\r\n" for k, v in headers.items() if v is not None)
        sock = Stream((text + extras + "\r\n").encode("ascii") + payload)
        logs = io.StringIO()
        with redirect_stderr(logs), redirect_stdout(logs):
            serve.Handler(sock, (client, 30002), self.server)
        head, body = sock.response.getvalue().split(b"\r\n\r\n", 1)
        self.assertEqual(int(head.split()[1]), status)
        self.assertIn(b"Cache-Control: no-store", head)
        self.assertIn(b"Referrer-Policy: same-origin", head)
        self.assertIn(b"frame-ancestors 'none'", head)
        self.assertNotIn(b"Access-Control-Allow-Origin", head)
        self.assertIn(b"Content-Length: %d\r\n" % len(body), head)
        self.assertNotIn("DO_NOT_LOG", logs.getvalue())
        self.assertNotIn(self.server.token, logs.getvalue())
        if status != 200:
            self.assertEqual(body, b"")
        return body

    def test_page(self):
        page = self.request(200, "GET", "/", b"")
        self.assertIn(b"connect-src 'self'", page)
        self.assertIn(b'name="referrer" content="same-origin"', page)
        self.assertIn(self.server.token.encode(), page)
        self.assertNotIn(b"connect-src 'none'", page)
        self.assertEqual(page, self.request(200, "GET", "/index.html", b""))
        self.request(403, "GET", "/", b"", {"Host": "localhost:31000"})
        self.request(403, "GET", "/", b"", {"Origin": "null"})
        self.request(404, "GET", "/native/engine.py", b"")
        self.request(404, "POST", "/segment?name=DO_NOT_LOG")
        self.request(501, "OPTIONS", "/segment", b"")
        with self.assertRaises(ValueError):
            serve.prepare_page(HTML + HTML, self.server.token)

    def test_prediction(self):
        body = self.request(200)
        self.assertEqual(body, (VOLUME % 3 + 1).astype(np.uint8).tobytes())
        self.assertEqual(len(self.calls), 1)
        volume, matrix, model = self.calls[0]
        np.testing.assert_array_equal(volume, VOLUME)
        np.testing.assert_array_equal(matrix, GRID["matrix"])
        self.assertEqual(model, "local-model")
        self.server.predict = lambda *a, **kw: VOLUME.astype(np.uint8)[:, :, ::-1]
        self.assertEqual(self.request(200), VOLUME.astype(np.uint8)[:, :, ::-1].tobytes())

    def test_authorization(self):
        for field in ["Host", "Origin", "X-VoxelFold"]:
            for bad in [None, "null", "https://example.invalid", "127.0.0.1:31001"]:
                with self.subTest(field=field, bad=bad):
                    self.request(403, overrides={field: bad})
            self.request(400, extras=f"{field}: {self.headers[field]}\r\n")
        self.request(403, client="192.0.2.1")
        self.assertFalse(self.calls)

    def test_framing(self):
        for field, value, status in [
            ("Content-Length", None, 411), ("Content-Length", "241", 400),
            ("Content-Length", "-1", 400), ("Content-Length", str(serve.MAX_BYTES+4), 413),
            ("Transfer-Encoding", "chunked", 400), ("Content-Encoding", "gzip", 400),
            ("Expect", "100-continue", 400), ("Content-Type", "text/plain", 415)
        ]:
            with self.subTest(field=field, value=value):
                self.request(status, overrides={field: value})
        self.request(400, extras="Content-Length: 240\r\n")
        self.request(400, payload=PAYLOAD[:-1])
        self.request(400, payload=np.full(VOLUME.shape, np.nan, "<f4").tobytes())
        self.assertFalse(self.calls)
        self.assertFalse(self.server.busy.locked())

    def test_grid(self):
        for header in ["", "{}", "123", "bad", "[]",
                       json.dumps(dict(GRID, dims=[5, 3, True])),
                       json.dumps(dict(GRID, dims=[5, 3])),
                       json.dumps(dict(GRID, matrix=np.zeros((3, 3)).tolist())),
                       json.dumps(dict(GRID, matrix=[[0, .6, 0], [.9, 0, 0], [1, 0, 2]])),
                       json.dumps(dict(GRID, matrix=[[0, .6, 0], [.9, 0, 0], [0, 0, np.nan]])),
                       json.dumps(dict(GRID, matrix=[[True, 0, 0], [0, 1, 0], [0, 0, 1]]))]:
            self.request(400, overrides={"X-Grid": header})
        self.request(413, overrides={"X-Grid": json.dumps(dict(GRID, dims=[500, 500, 500]))})
        self.assertFalse(self.calls)

    def test_busy_and_invalid_predictions(self):
        with self.server.busy:
            self.request(409)
        self.assertFalse(self.calls)

        def crash(*args, **kwargs):
            raise ValueError("DO_NOT_LOG_ENGINE_TRACE")
        self.server.predict = crash
        self.request(422)
        for result in [VOLUME, VOLUME.astype(np.uint8)[0], np.zeros_like(VOLUME, np.uint8), None]:
            self.server.predict = lambda *a, **kw: result
            self.request(422)
            self.assertFalse(self.server.busy.locked())


if __name__ == "__main__":
    unittest.main()
