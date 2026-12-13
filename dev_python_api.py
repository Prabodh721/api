"""
Zero-dependency Python 3 HTTP server used automatically by server.ts when Flask
is not installed in the cloud preview container. Uses the exact same rate_limiter.py
and SQLite rate_limit.db database as app.py.
"""

import json
import os
import sys
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

from rate_limiter import (
    MAX_REQUESTS,
    WINDOW_SECONDS,
    check_rate_limit,
    get_monitor_data,
    get_user_status,
    init_db,
    log_bad_request,
    reset_db,
    validate_user_id,
)

ENGINE_LABEL = "Python 3.11 + SQLite (rate_limit.db)"
CLIENT_DISCONNECT_ERRORS = (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, TimeoutError)


class QuietThreadingHTTPServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True

    def handle_error(self, request, client_address):
        _, exc, _ = sys.exc_info()
        if isinstance(exc, CLIENT_DISCONNECT_ERRORS):
            return
        print(f"[python] Unhandled error from {client_address}: {exc}", file=sys.stderr, flush=True)
        traceback.print_exc(file=sys.stderr)


class RateLimitHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format, *args):
        # Keep stdout clean while preserving errors
        pass

    def handle(self):
        try:
            super().handle()
        except CLIENT_DISCONNECT_ERRORS:
            self.close_connection = True
        except OSError:
            self.close_connection = True

    def finish(self):
        try:
            super().finish()
        except CLIENT_DISCONNECT_ERRORS:
            pass
        except OSError:
            pass

    def _send_json(self, status_code, payload, extra_headers=None):
        body = json.dumps(payload).encode("utf-8")
        self.close_connection = True
        try:
            self.send_response(status_code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Connection", "close")
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Backend-Engine", ENGINE_LABEL)
            if extra_headers:
                for key, value in extra_headers.items():
                    self.send_header(key, str(value))
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(body)
        except CLIENT_DISCONNECT_ERRORS:
            pass
        except OSError:
            pass

    def _handle_api_data(self, method):
        parsed = urlparse(self.path)
        query = parse_qs(parsed.query)
        raw_user_id = self.headers.get("X-User-ID")
        if raw_user_id is None and "user_id" in query:
            raw_user_id = query["user_id"][0]

        user_id = raw_user_id.strip() if isinstance(raw_user_id, str) else ""

        if not validate_user_id(user_id):
            log_bad_request(user_id, method, "/api/data")
            self._send_json(
                400,
                {
                    "status": "error",
                    "message": "Missing or invalid user ID. Send it in the X-User-ID header.",
                    "http_status": 400,
                },
            )
            return

        result = check_rate_limit(user_id, method=method, endpoint="/api/data")

        if not result["allowed"]:
            self._send_json(
                429,
                {
                    "status": "error",
                    "message": f"Too Many Requests: limit is {MAX_REQUESTS} per {WINDOW_SECONDS} seconds.",
                    "user_id": user_id,
                    "requests_used": result["requests_used"],
                    "requests_remaining": 0,
                    "limit": MAX_REQUESTS,
                    "window_seconds": WINDOW_SECONDS,
                    "retry_after_seconds": result["retry_after"],
                    "window_reset_in": result["window_reset_in"],
                    "server_time": result["now"],
                },
                extra_headers={
                    "Retry-After": result["retry_after"],
                    "X-RateLimit-Limit": MAX_REQUESTS,
                    "X-RateLimit-Remaining": 0,
                    "X-RateLimit-Reset": result["retry_after"],
                },
            )
            return

        self._send_json(
            200,
            {
                "status": "success",
                "message": "Request accepted",
                "user_id": user_id,
                "requests_used": result["requests_used"],
                "requests_remaining": result["requests_remaining"],
                "limit": MAX_REQUESTS,
                "window_seconds": WINDOW_SECONDS,
                "window_reset_in": result["window_reset_in"],
                "oldest_ts": result["oldest_ts"],
                "server_time": result["now"],
            },
            extra_headers={
                "X-RateLimit-Limit": MAX_REQUESTS,
                "X-RateLimit-Remaining": result["requests_remaining"],
                "X-RateLimit-Reset": int(round(result["window_reset_in"])),
            },
        )

    def do_HEAD(self):
        self._send_json(200, {"status": "ok", "engine": ENGINE_LABEL})

    def do_GET(self):
        try:
            parsed = urlparse(self.path)
            query = parse_qs(parsed.query)

            if parsed.path == "/api/data":
                self._handle_api_data("GET")
            elif parsed.path == "/api/status":
                raw_user_id = self.headers.get("X-User-ID") or (query.get("user_id") or ["user1"])[0]
                user_id = raw_user_id.strip() if isinstance(raw_user_id, str) else ""
                if not validate_user_id(user_id):
                    self._send_json(400, {"status": "error", "message": "Invalid user_id parameter."})
                    return
                self._send_json(200, get_user_status(user_id))
            elif parsed.path == "/api/monitor":
                data = get_monitor_data()
                data["engine"] = ENGINE_LABEL
                self._send_json(200, data)
            elif parsed.path == "/api/health":
                self._send_json(200, {"status": "ok", "engine": ENGINE_LABEL})
            else:
                self._send_json(404, {"status": "error", "message": "Endpoint not found."})
        except Exception as exc:
            print(f"[python] Error in GET {self.path}: {exc}", file=sys.stderr, flush=True)
            traceback.print_exc(file=sys.stderr)
            self._send_json(500, {"status": "error", "message": "Internal rate limiter error."})

    def do_POST(self):
        try:
            raw_len = self.headers.get("Content-Length", "0") or "0"
            try:
                content_len = max(0, min(int(raw_len), 1_048_576))
            except ValueError:
                content_len = 0
            if content_len > 0:
                self.rfile.read(content_len)

            parsed = urlparse(self.path)
            if parsed.path == "/api/data":
                self._handle_api_data("POST")
            elif parsed.path == "/api/reset":
                reset_db()
                self._send_json(
                    200,
                    {"status": "success", "message": "All rate limit records and audit history cleared."},
                )
            else:
                self._send_json(404, {"status": "error", "message": "Endpoint not found."})
        except Exception as exc:
            print(f"[python] Error in POST {self.path}: {exc}", file=sys.stderr, flush=True)
            traceback.print_exc(file=sys.stderr)
            self._send_json(500, {"status": "error", "message": "Internal rate limiter error."})


if __name__ == "__main__":
    init_db()
    port = int(os.environ.get("PORT", "5001"))
    server = QuietThreadingHTTPServer(("127.0.0.1", port), RateLimitHandler)
    print(f"Python SQLite Rate Limiter listening on http://127.0.0.1:{port}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        sys.exit(0)
