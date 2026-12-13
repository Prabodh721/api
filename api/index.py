import os
import sys
from urllib.parse import parse_qsl, urlencode

# Ensure project root is importable inside Vercel's Python serverless runtime
ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if ROOT_DIR not in sys.path:
    sys.path.insert(0, ROOT_DIR)

from app import app  # noqa: E402,F401


class _VercelPathFixMiddleware:
    def __init__(self, wsgi_app):
        self.wsgi_app = wsgi_app

    def __call__(self, environ, start_response):
        path_info = environ.get("PATH_INFO", "")
        raw_qs = environ.get("QUERY_STRING", "")
        rewritten_path = None

        if raw_qs:
            pairs = parse_qsl(raw_qs, keep_blank_values=True)
            kept = []
            for key, value in pairs:
                if key == "__path" and rewritten_path is None:
                    rewritten_path = value
                else:
                    kept.append((key, value))
            if rewritten_path is not None:
                environ["QUERY_STRING"] = urlencode(kept)

        if path_info in ("", "/", "/api/index", "/api/index.py"):
            if rewritten_path and rewritten_path.startswith("/api/"):
                environ["PATH_INFO"] = rewritten_path
            else:
                orig_uri = (
                    environ.get("HTTP_X_FORWARDED_URI")
                    or environ.get("HTTP_X_ORIGINAL_URL")
                    or ""
                )
                if orig_uri.startswith("/api/"):
                    environ["PATH_INFO"] = orig_uri.split("?", 1)[0]

        return self.wsgi_app(environ, start_response)


if not getattr(app, "_vercel_path_wrapped", False):
    app.wsgi_app = _VercelPathFixMiddleware(app.wsgi_app)
    app._vercel_path_wrapped = True
