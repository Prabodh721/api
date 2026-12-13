import os
from flask import Flask, jsonify, request, send_from_directory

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

DIST_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "dist")

app = Flask(__name__, static_folder=DIST_DIR if os.path.isdir(DIST_DIR) else None, static_url_path="")
app.json.sort_keys = False  # Keep JSON keys in deterministic order


@app.route("/api/data", methods=["GET", "POST"])
def api_data():
    raw_user_id = request.headers.get("X-User-ID")
    if raw_user_id is None:
        raw_user_id = request.args.get("user_id")

    user_id = raw_user_id.strip() if isinstance(raw_user_id, str) else ""

    if not validate_user_id(user_id):
        log_bad_request(user_id, request.method, "/api/data")
        msg = "Missing or invalid user ID. Send it in the X-User-ID header."
        resp = jsonify(
            status="error",
            message=msg,
            http_status=400,
        )
        resp.status_code = 400
        resp.headers["X-Backend-Engine"] = "Flask + SQLite (rate_limit.db)"
        return resp

    result = check_rate_limit(user_id, method=request.method, endpoint="/api/data")

    if not result["allowed"]:
        msg = f"Too Many Requests: limit is {MAX_REQUESTS} per {WINDOW_SECONDS} seconds."
        resp = jsonify(
            status="error",
            message=msg,
            user_id=user_id,
            requests_used=result["requests_used"],
            requests_remaining=0,
            limit=MAX_REQUESTS,
            window_seconds=WINDOW_SECONDS,
            retry_after_seconds=result["retry_after"],
            window_reset_in=result["window_reset_in"],
            server_time=result["now"],
        )
        resp.status_code = 429
        resp.headers["Retry-After"] = str(result["retry_after"])
        resp.headers["X-RateLimit-Limit"] = str(MAX_REQUESTS)
        resp.headers["X-RateLimit-Remaining"] = "0"
        resp.headers["X-RateLimit-Reset"] = str(result["retry_after"])
        resp.headers["X-Backend-Engine"] = "Flask + SQLite (rate_limit.db)"
        return resp

    resp = jsonify(
        status="success",
        message="Request accepted",
        user_id=user_id,
        requests_used=result["requests_used"],
        requests_remaining=result["requests_remaining"],
        limit=MAX_REQUESTS,
        window_seconds=WINDOW_SECONDS,
        window_reset_in=result["window_reset_in"],
        oldest_ts=result["oldest_ts"],
        server_time=result["now"],
    )
    resp.status_code = 200
    resp.headers["X-RateLimit-Limit"] = str(MAX_REQUESTS)
    resp.headers["X-RateLimit-Remaining"] = str(result["requests_remaining"])
    resp.headers["X-RateLimit-Reset"] = str(int(round(result["window_reset_in"])))
    resp.headers["X-Backend-Engine"] = "Flask + SQLite (rate_limit.db)"
    return resp


@app.route("/api/status", methods=["GET"])
def api_status():
    raw_user_id = request.headers.get("X-User-ID") or request.args.get("user_id") or "user1"
    user_id = raw_user_id.strip()
    if not validate_user_id(user_id):
        return jsonify(status="error", message="Invalid user_id parameter."), 400
    resp = jsonify(get_user_status(user_id))
    resp.headers["X-Backend-Engine"] = "Flask + SQLite (rate_limit.db)"
    return resp, 200


@app.route("/api/monitor", methods=["GET"])
def api_monitor():
    data = get_monitor_data()
    data["engine"] = "Flask + SQLite (rate_limit.db)"
    resp = jsonify(data)
    resp.headers["X-Backend-Engine"] = "Flask + SQLite (rate_limit.db)"
    return resp, 200


@app.route("/api/reset", methods=["POST"])
def api_reset():
    reset_db()
    resp = jsonify(status="success", message="All rate limit records and audit history cleared.")
    resp.headers["X-Backend-Engine"] = "Flask + SQLite (rate_limit.db)"
    return resp, 200


@app.route("/api/health", methods=["GET"])
def api_health():
    return jsonify(status="ok", engine="Flask + SQLite (rate_limit.db)"), 200


@app.route("/api/source-files", methods=["GET"])
def api_source_files():
    base_dir = os.path.dirname(os.path.abspath(__file__))
    allowed = ("app.py", "rate_limiter.py", "requirements.txt", "README.md")
    files = []
    for name in allowed:
        path = os.path.join(base_dir, name)
        content = ""
        if os.path.isfile(path):
            with open(path, "r", encoding="utf-8") as f:
                content = f.read()
        files.append({"name": name, "content": content})
    return jsonify(files=files), 200


@app.route("/api/deploy-check", methods=["GET"])
def api_deploy_check():
    import datetime
    import json

    base_dir = os.path.dirname(os.path.abspath(__file__))
    manifest_names = ("package.json", "vercel.json", "requirements.txt", "api/index.py")
    manifests = []
    for name in manifest_names:
        path = os.path.join(base_dir, name)
        content = ""
        if os.path.isfile(path):
            with open(path, "r", encoding="utf-8") as f:
                content = f.read()
        manifests.append({"name": name, "content": content})

    pkg = {}
    try:
        pkg = json.loads(manifests[0]["content"] or "{}")
    except Exception:
        pkg = {}

    deps = pkg.get("dependencies", {})
    dev_deps = pkg.get("devDependencies", {})
    vite_ver = deps.get("vite", "missing")
    tailwind_vite_ver = deps.get("@tailwindcss/vite", "missing")
    react_plugin_ver = deps.get("@vitejs/plugin-react", "missing")
    esbuild_ver = dev_deps.get("esbuild") or deps.get("esbuild") or "transitive"
    tsx_ver = dev_deps.get("tsx", "missing")

    has_legacy = (
        "0.25" in esbuild_ver
        or "8.3.0" in vite_ver
        or "4.3.3" in tailwind_vite_ver
    )

    return jsonify(
        checkedAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
        dependencies={
            "vite": vite_ver,
            "esbuild": esbuild_ver,
            "tailwindVite": tailwind_vite_ver,
            "reactPlugin": react_plugin_ver,
            "tsx": tsx_ver,
        },
        checks={
            "vercelConfigPresent": os.path.isfile(os.path.join(base_dir, "vercel.json")),
            "pythonEntrypointPresent": os.path.isfile(os.path.join(base_dir, "api/index.py")),
            "requirementsPresent": os.path.isfile(os.path.join(base_dir, "requirements.txt")),
            "lockfilePresent": os.path.isfile(os.path.join(base_dir, "package-lock.json")),
            "hasLegacyConflicts": has_legacy,
        },
        manifests=manifests,
    ), 200


@app.route("/", defaults={"path": ""})
@app.route("/<path:path>")
def serve_frontend(path):
    if os.path.isdir(DIST_DIR):
        target = os.path.join(DIST_DIR, path)
        if path and os.path.isfile(target):
            return send_from_directory(DIST_DIR, path)
        index_path = os.path.join(DIST_DIR, "index.html")
        if os.path.isfile(index_path):
            return send_from_directory(DIST_DIR, "index.html")
    return jsonify(
        service="API Rate Limiting Service",
        note="Frontend build not found in dist/. Run 'npm run build' or access /api/data directly.",
    ), 200


init_db()

if __name__ == "__main__":
    port = int(os.environ.get("PORT", "5000"))
    app.run(host="127.0.0.1", port=port, debug=False)
