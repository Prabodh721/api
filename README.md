# API Rate Limiting Service (BCS515C — Part B)

A rolling 60-second API rate limiting service built with **Python 3**, **Flask**, **SQLite (`rate_limit.db`)**, and an interactive **Developer Monitoring Dashboard**.

Each user is allowed a maximum of **5 API requests per rolling 60-second window**. On the 6th request inside the window, the server responds with `HTTP 429 Too Many Requests` and a `Retry-After` header, while keeping limits completely independent per `X-User-ID`.

---

## Project Structure

```text
api-rate-limiting-service/
├── app.py                # Flask REST API server + static dashboard host
├── rate_limiter.py       # SQLite rolling-window engine (BEGIN IMMEDIATE locking)
├── dev_python_api.py     # Stdlib Python HTTP fallback sharing rate_limiter.py
├── rate_limit.db         # Auto-created SQLite database (requests + audit_log)
├── requirements.txt      # Python dependencies (Flask)
├── server.ts             # Node/Vite dev proxy bridging frontend to Python backend
├── package.json          # Frontend build scripts
├── index.html            # Frontend entry point
├── src/                  # React + Tailwind dashboard UI
└── README.md             # Setup, execution, and demonstration guide
```

---

## Prerequisites

- **Python 3.9+** (`python --version` or `python3 --version`)
- **pip** (for installing Flask)
- **Node.js 18+** (only if rebuilding the frontend bundle into `dist/`)

---

## Step-by-Step Local Installation & Execution

### 1. Create and activate a virtual environment (recommended)

```bash
python3 -m venv venv
source venv/bin/activate        # macOS / Linux
# venv\Scripts\activate         # Windows PowerShell / CMD
```

### 2. Install Python dependencies

```bash
pip install -r requirements.txt
```

### 3. Build the frontend dashboard for Flask

```bash
npm install
npm run build
```

### 4. Run the Flask + SQLite backend server

```bash
python app.py
```

Open **`http://127.0.0.1:5000`** in your browser to view the live dashboard, or test the REST API directly with `curl` or Postman.

*(If port `5000` is occupied on macOS by AirPlay Receiver, run `PORT=5050 python app.py`.)*

---

## API Endpoints

| Method | Endpoint | Header / Params | Responses |
| :--- | :--- | :--- | :--- |
| `GET` / `POST` | `/api/data` | `X-User-ID: user1` (or `?user_id=user1`) | `200 OK`, `400 Bad Request`, `429 Too Many Requests` |
| `GET` | `/api/status?user_id=user1` | Optional `X-User-ID` | `200 OK` (reads active quota without consuming a request) |
| `GET` | `/api/monitor` | — | `200 OK` (returns SQLite `requests` & `audit_log` state) |
| `POST` | `/api/reset` | — | `200 OK` (clears `rate_limit.db` for fresh demos) |

---

## Testing with `curl` or Postman

1. **Send 5 allowed requests as `user1` (`200 OK`):**
   ```bash
   for i in {1..5}; do
     curl -i -H "X-User-ID: user1" http://127.0.0.1:5000/api/data
   done
   ```
2. **Send 6th request as `user1` (`429 Too Many Requests` + `Retry-After`):**
   ```bash
   curl -i -H "X-User-ID: user1" http://127.0.0.1:5000/api/data
   ```
3. **Verify independent quota for `user2` (`200 OK`):**
   ```bash
   curl -i -H "X-User-ID: user2" http://127.0.0.1:5000/api/data
   ```
4. **Verify missing header rejection (`400 Bad Request`):**
   ```bash
   curl -i http://127.0.0.1:5000/api/data
   ```

---

## Deploying to Vercel

This project includes `vercel.json` and `api/index.py` so you can deploy both the Vite dashboard and Flask API to Vercel:

1. Push the repository to GitHub (or install Vercel CLI with `npm i -g vercel`).
2. Import the repository in **vercel.com** (or run `vercel --prod`). Vercel automatically runs `npm run build` for `dist/` and deploys `api/index.py` with `requirements.txt` (`Flask>=3.0.0`).
3. **Important SQLite Note:** Vercel serverless functions use an ephemeral `/tmp/rate_limit.db` storage layer per container instance. For live college viva presentations where persistent single-instance `rate_limit.db` is expected, running `python app.py` locally (or on a stateful host like Render/Railway) is recommended.

