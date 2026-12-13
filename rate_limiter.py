import math
import os
import re
import sqlite3
import time

def _resolve_db_file():
    explicit = os.environ.get("RATE_LIMIT_DB")
    if explicit:
        return explicit
    if os.environ.get("VERCEL") or os.environ.get("VERCEL_ENV"):
        return "/tmp/rate_limit.db"
    local_path = os.path.abspath("rate_limit.db")
    parent_dir = os.path.dirname(local_path) or "."
    if not os.access(parent_dir, os.W_OK):
        return "/tmp/rate_limit.db"
    return "rate_limit.db"


DB_FILE = _resolve_db_file()
MAX_REQUESTS = 5        # Allowed requests per user in the rolling window
WINDOW_SECONDS = 60     # Rolling time window in seconds
USER_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")


def get_connection():
    """Open SQLite connection with manual transaction control for concurrency safety."""
    conn = sqlite3.connect(DB_FILE, timeout=30.0, isolation_level=None)
    conn.execute("PRAGMA busy_timeout=15000")
    return conn


def init_db():
    """Create the requests and audit_log tables if they do not exist."""
    conn = get_connection()
    try:
        try:
            conn.execute("PRAGMA journal_mode=WAL")
        except sqlite3.OperationalError:
            pass
        conn.execute(
            "CREATE TABLE IF NOT EXISTS requests ("
            "id INTEGER PRIMARY KEY AUTOINCREMENT, "
            "user_id TEXT NOT NULL, "
            "ts REAL NOT NULL)"
        )
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_user_ts ON requests (user_id, ts)"
        )
        conn.execute(
            "CREATE TABLE IF NOT EXISTS audit_log ("
            "id INTEGER PRIMARY KEY AUTOINCREMENT, "
            "user_id TEXT NOT NULL, "
            "method TEXT NOT NULL, "
            "endpoint TEXT NOT NULL, "
            "status_code INTEGER NOT NULL, "
            "outcome TEXT NOT NULL, "
            "requests_used INTEGER NOT NULL, "
            "requests_remaining INTEGER NOT NULL, "
            "retry_after INTEGER NOT NULL DEFAULT 0, "
            "ts REAL NOT NULL)"
        )
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_audit_ts ON audit_log (ts DESC)"
        )
    finally:
        conn.close()


def validate_user_id(user_id):
    """Return True when user_id matches 1..64 safe identifier characters."""
    if not user_id or not isinstance(user_id, str):
        return False
    return USER_ID_RE.fullmatch(user_id) is not None


def check_rate_limit(user_id, method="GET", endpoint="/api/data"):
    """
    Evaluate rolling 60-second limit atomically inside a BEGIN IMMEDIATE transaction.
    Returns dict with decision, counts, retry_after, oldest_ts, and window_reset_in.
    """
    now = time.time()
    cutoff = now - WINDOW_SECONDS
    conn = get_connection()
    try:
        conn.execute("BEGIN IMMEDIATE")
        # Automatic deletion of expired request records outside the rolling 60s window
        deleted = conn.execute("DELETE FROM requests WHERE ts <= ?", (cutoff,)).rowcount

        count, oldest = conn.execute(
            "SELECT COUNT(*), MIN(ts) FROM requests WHERE user_id = ? AND ts > ?",
            (user_id, cutoff),
        ).fetchone()
        count = count or 0

        if count >= MAX_REQUESTS:
            retry_after = max(1, math.ceil((oldest + WINDOW_SECONDS) - now)) if oldest else WINDOW_SECONDS
            conn.execute(
                "INSERT INTO audit_log (user_id, method, endpoint, status_code, outcome, "
                "requests_used, requests_remaining, retry_after, ts) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (user_id, method, endpoint, 429, "REJECTED", count, 0, retry_after, now),
            )
            conn.execute("COMMIT")
            return {
                "allowed": False,
                "requests_used": count,
                "requests_remaining": 0,
                "retry_after": retry_after,
                "oldest_ts": oldest,
                "window_reset_in": round(max(0.0, (oldest + WINDOW_SECONDS) - now), 2) if oldest else 0.0,
                "expired_cleaned": deleted,
                "now": now,
            }

        conn.execute("INSERT INTO requests (user_id, ts) VALUES (?, ?)", (user_id, now))
        used = count + 1
        remaining = MAX_REQUESTS - used
        effective_oldest = oldest if oldest is not None else now
        window_reset_in = round(max(0.0, (effective_oldest + WINDOW_SECONDS) - now), 2)

        conn.execute(
            "INSERT INTO audit_log (user_id, method, endpoint, status_code, outcome, "
            "requests_used, requests_remaining, retry_after, ts) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (user_id, method, endpoint, 200, "ACCEPTED", used, remaining, 0, now),
        )
        conn.execute("COMMIT")
        return {
            "allowed": True,
            "requests_used": used,
            "requests_remaining": remaining,
            "retry_after": 0,
            "oldest_ts": effective_oldest,
            "window_reset_in": window_reset_in,
            "expired_cleaned": deleted,
            "now": now,
        }
    except Exception:
        try:
            conn.execute("ROLLBACK")
        except Exception:
            pass
        raise
    finally:
        conn.close()


def log_bad_request(raw_user_id, method="GET", endpoint="/api/data"):
    """Record a 400 Bad Request event in audit_log without touching requests."""
    now = time.time()
    label = raw_user_id if raw_user_id else "(missing)"
    conn = get_connection()
    try:
        conn.execute("BEGIN IMMEDIATE")
        conn.execute(
            "INSERT INTO audit_log (user_id, method, endpoint, status_code, outcome, "
            "requests_used, requests_remaining, retry_after, ts) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (label[:64], method, endpoint, 400, "BAD_REQUEST", 0, 0, 0, now),
        )
        conn.execute("COMMIT")
    except Exception:
        try:
            conn.execute("ROLLBACK")
        except Exception:
            pass
        raise
    finally:
        conn.close()


def get_user_status(user_id):
    """Return active window usage for user_id without consuming a request."""
    now = time.time()
    cutoff = now - WINDOW_SECONDS
    conn = get_connection()
    try:
        conn.execute("BEGIN IMMEDIATE")
        conn.execute("DELETE FROM requests WHERE ts <= ?", (cutoff,))
        rows = conn.execute(
            "SELECT id, ts FROM requests WHERE user_id = ? AND ts > ? ORDER BY ts ASC",
            (user_id, cutoff),
        ).fetchall()
        conn.execute("COMMIT")
    except Exception:
        try:
            conn.execute("ROLLBACK")
        except Exception:
            pass
        raise
    finally:
        conn.close()

    used = len(rows)
    remaining = max(0, MAX_REQUESTS - used)
    oldest = rows[0][1] if rows else None
    reset_in = round(max(0.0, (oldest + WINDOW_SECONDS) - now), 2) if oldest else 0.0
    return {
        "user_id": user_id,
        "requests_used": used,
        "requests_remaining": remaining,
        "limit": MAX_REQUESTS,
        "window_seconds": WINDOW_SECONDS,
        "oldest_ts": oldest,
        "window_reset_in": reset_in,
        "timestamps": [{"id": r[0], "ts": r[1], "expires_in": round(max(0.0, (r[1] + WINDOW_SECONDS) - now), 2)} for r in rows],
        "server_time": now,
    }


def get_monitor_data():
    """Return full database monitoring metrics, per-user summaries, active requests, and audit history."""
    now = time.time()
    cutoff = now - WINDOW_SECONDS
    conn = get_connection()
    try:
        conn.execute("BEGIN IMMEDIATE")
        expired_cleaned = conn.execute("DELETE FROM requests WHERE ts <= ?", (cutoff,)).rowcount

        active_rows = conn.execute(
            "SELECT id, user_id, ts FROM requests WHERE ts > ? ORDER BY ts DESC",
            (cutoff,),
        ).fetchall()

        audit_rows = conn.execute(
            "SELECT id, user_id, method, endpoint, status_code, outcome, "
            "requests_used, requests_remaining, retry_after, ts "
            "FROM audit_log ORDER BY id DESC LIMIT 100"
        ).fetchall()

        totals_row = conn.execute(
            "SELECT "
            "COUNT(*), "
            "SUM(CASE WHEN status_code = 200 THEN 1 ELSE 0 END), "
            "SUM(CASE WHEN status_code = 429 THEN 1 ELSE 0 END), "
            "SUM(CASE WHEN status_code = 400 THEN 1 ELSE 0 END) "
            "FROM audit_log"
        ).fetchone()

        user_audit_rows = conn.execute(
            "SELECT user_id, "
            "SUM(CASE WHEN status_code = 200 THEN 1 ELSE 0 END) AS accepted_total, "
            "SUM(CASE WHEN status_code = 429 THEN 1 ELSE 0 END) AS rejected_total, "
            "MAX(ts) AS last_ts "
            "FROM audit_log WHERE status_code IN (200, 429) "
            "GROUP BY user_id ORDER BY last_ts DESC"
        ).fetchall()
        conn.execute("COMMIT")
    except Exception:
        try:
            conn.execute("ROLLBACK")
        except Exception:
            pass
        raise
    finally:
        conn.close()

    # Group active window timestamps per user
    active_by_user = {}
    for row_id, uid, ts in active_rows:
        active_by_user.setdefault(uid, []).append(ts)

    users_summary = []
    seen_users = set()
    for uid, acc_tot, rej_tot, last_ts in user_audit_rows:
        seen_users.add(uid)
        ts_list = sorted(active_by_user.get(uid, []))
        active_count = len(ts_list)
        oldest = ts_list[0] if ts_list else None
        reset_in = round(max(0.0, (oldest + WINDOW_SECONDS) - now), 2) if oldest else 0.0
        users_summary.append({
            "user_id": uid,
            "active_requests": active_count,
            "remaining": max(0, MAX_REQUESTS - active_count),
            "accepted_total": acc_tot or 0,
            "rejected_total": rej_tot or 0,
            "total_requests": (acc_tot or 0) + (rej_tot or 0),
            "oldest_ts": oldest,
            "window_reset_in": reset_in,
            "timestamps": ts_list,
            "last_request_ts": last_ts,
        })

    for uid, ts_list in active_by_user.items():
        if uid not in seen_users:
            sorted_ts = sorted(ts_list)
            oldest = sorted_ts[0]
            users_summary.append({
                "user_id": uid,
                "active_requests": len(sorted_ts),
                "remaining": max(0, MAX_REQUESTS - len(sorted_ts)),
                "accepted_total": len(sorted_ts),
                "rejected_total": 0,
                "total_requests": len(sorted_ts),
                "oldest_ts": oldest,
                "window_reset_in": round(max(0.0, (oldest + WINDOW_SECONDS) - now), 2),
                "timestamps": sorted_ts,
                "last_request_ts": sorted_ts[-1],
            })

    total_requests = totals_row[0] or 0
    accepted_requests = totals_row[1] or 0
    rejected_429 = totals_row[2] or 0
    bad_400 = totals_row[3] or 0

    return {
        "server_time": now,
        "limit": MAX_REQUESTS,
        "window_seconds": WINDOW_SECONDS,
        "expired_cleaned": expired_cleaned,
        "totals": {
            "total_requests": total_requests,
            "successful_requests": accepted_requests,
            "rejected_requests": rejected_429 + bad_400,
            "rate_limited_429": rejected_429,
            "bad_requests_400": bad_400,
        },
        "users": users_summary,
        "active_records": [
            {
                "id": r[0],
                "user_id": r[1],
                "ts": r[2],
                "age_seconds": round(max(0.0, now - r[2]), 2),
                "expires_in": round(max(0.0, (r[2] + WINDOW_SECONDS) - now), 2),
            }
            for r in active_rows
        ],
        "audit_history": [
            {
                "id": r[0],
                "user_id": r[1],
                "method": r[2],
                "endpoint": r[3],
                "status_code": r[4],
                "outcome": r[5],
                "requests_used": r[6],
                "requests_remaining": r[7],
                "retry_after": r[8],
                "ts": r[9],
            }
            for r in audit_rows
        ],
    }


def reset_db():
    """Delete all stored rate limit and audit history records."""
    conn = get_connection()
    try:
        conn.execute("BEGIN IMMEDIATE")
        conn.execute("DELETE FROM requests")
        conn.execute("DELETE FROM audit_log")
        has_seq = conn.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='sqlite_sequence'"
        ).fetchone()
        if has_seq:
            conn.execute("DELETE FROM sqlite_sequence WHERE name IN ('requests', 'audit_log')")
        conn.execute("COMMIT")
    except Exception:
        try:
            conn.execute("ROLLBACK")
        except Exception:
            pass
        raise
    finally:
        conn.close()
