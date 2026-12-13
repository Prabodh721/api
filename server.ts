import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import express from "express";
import { createServer as createViteServer } from "vite";

const PORT = 3000;
const PYTHON_PORT = 5001;
const ROOT_DIR = process.cwd();

let pythonProcess: ChildProcess | null = null;

function hasFlaskInstalled(): boolean {
  const probe = spawnSync("python3", ["-c", "import flask"], {
    cwd: ROOT_DIR,
    stdio: "ignore",
  });
  return probe.status === 0;
}

function startPythonBackend(): void {
  if (pythonProcess) {
    return;
  }
  const useFlask = hasFlaskInstalled();
  const entryScript = useFlask ? "app.py" : "dev_python_api.py";
  console.log(`[backend] Starting Python rate limiter (${entryScript}) on port ${PYTHON_PORT}`);

  pythonProcess = spawn("python3", [entryScript], {
    cwd: ROOT_DIR,
    env: {
      ...process.env,
      PORT: String(PYTHON_PORT),
      PYTHONUNBUFFERED: "1",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  pythonProcess.stdout?.on("data", (chunk) => {
    process.stdout.write(`[python] ${chunk.toString()}`);
  });
  pythonProcess.stderr?.on("data", (chunk) => {
    process.stderr.write(`[python] ${chunk.toString()}`);
  });
  pythonProcess.on("exit", (code) => {
    console.warn(`[backend] Python process exited with code ${code}`);
    pythonProcess = null;
  });
}

function waitForPythonReady(retries = 25, delayMs = 120): Promise<void> {
  return new Promise((resolve, reject) => {
    const attempt = (remaining: number) => {
      const req = http.get(
        {
          hostname: "127.0.0.1",
          port: PYTHON_PORT,
          path: "/api/health",
          agent: false,
          headers: { connection: "close" },
        },
        (res) => {
          res.resume();
          if (res.statusCode && res.statusCode < 500) {
            resolve();
          } else if (remaining > 0) {
            setTimeout(() => attempt(remaining - 1), delayMs);
          } else {
            reject(new Error("Python backend health check failed"));
          }
        },
      );
      req.on("error", () => {
        if (remaining > 0) {
          setTimeout(() => attempt(remaining - 1), delayMs);
        } else {
          reject(new Error("Python backend did not start in time"));
        }
      });
    };
    attempt(retries);
  });
}

function proxyToPython(req: express.Request, res: express.Response): void {
  if (!pythonProcess) {
    startPythonBackend();
  }

  const forwardHeaders: Record<string, string | string[]> = {};
  for (const [key, value] of Object.entries(req.headers)) {
    const lower = key.toLowerCase();
    if (value !== undefined && lower !== "host" && lower !== "connection" && lower !== "keep-alive") {
      forwardHeaders[key] = value;
    }
  }
  forwardHeaders.connection = "close";

  const proxyReq = http.request(
    {
      hostname: "127.0.0.1",
      port: PYTHON_PORT,
      path: req.originalUrl,
      method: req.method,
      agent: false,
      headers: forwardHeaders,
    },
    (proxyRes) => {
      res.status(proxyRes.statusCode ?? 502);
      for (const [key, value] of Object.entries(proxyRes.headers)) {
        if (value !== undefined && key.toLowerCase() !== "connection") {
          res.setHeader(key, value);
        }
      }
      proxyRes.on("error", () => {
        if (!res.writableEnded) {
          res.end();
        }
      });
      proxyRes.pipe(res);
    },
  );

  res.on("close", () => {
    if (!res.writableEnded) {
      proxyReq.destroy();
    }
  });

  proxyReq.on("error", (err) => {
    if (!res.headersSent && !res.destroyed) {
      res.status(502).json({
        status: "error",
        message: `Python rate limiter unavailable: ${err.message}`,
      });
    }
  });

  req.pipe(proxyReq);
}

const ALLOWLISTED_SOURCE_FILES = [
  "app.py",
  "rate_limiter.py",
  "requirements.txt",
  "README.md",
] as const;

async function bootstrap(): Promise<void> {
  startPythonBackend();
  await waitForPythonReady().catch((err) => {
    console.error("[backend] Warning:", err.message);
  });

  const app = express();
  app.disable("x-powered-by");

  // Serve read-only source files for the Architecture & Code view
  app.get("/api/source-files", (_req, res) => {
    const files = ALLOWLISTED_SOURCE_FILES.map((filename) => {
      const fullPath = path.resolve(ROOT_DIR, filename);
      const content = fs.existsSync(fullPath) ? fs.readFileSync(fullPath, "utf8") : "";
      return { name: filename, content };
    });
    res.json({ files });
  });

  // Serve read-only deployment readiness and manifest inspection
  app.get("/api/deploy-check", (_req, res) => {
    const manifestNames = [
      "package.json",
      "vercel.json",
      "requirements.txt",
      "api/index.py",
    ] as const;

    const manifests = manifestNames.map((name) => {
      const fullPath = path.resolve(ROOT_DIR, name);
      const content = fs.existsSync(fullPath) ? fs.readFileSync(fullPath, "utf8") : "";
      return { name, content };
    });

    const pkgRaw = manifests[0]?.content || "{}";
    let pkg: {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    } = {};
    try {
      pkg = JSON.parse(pkgRaw);
    } catch {
      pkg = {};
    }

    const deps = pkg.dependencies ?? {};
    const devDeps = pkg.devDependencies ?? {};
    const viteVer = deps.vite ?? "missing";
    const tailwindViteVer = deps["@tailwindcss/vite"] ?? "missing";
    const reactPluginVer = deps["@vitejs/plugin-react"] ?? "missing";
    const esbuildVer = devDeps.esbuild ?? deps.esbuild ?? "transitive";
    const tsxVer = devDeps.tsx ?? "missing";

    const hasLegacyConflicts =
      esbuildVer.includes("0.25") ||
      viteVer.includes("8.3.0") ||
      tailwindViteVer.includes("4.3.3");

    res.json({
      checkedAt: new Date().toISOString(),
      dependencies: {
        vite: viteVer,
        esbuild: esbuildVer,
        tailwindVite: tailwindViteVer,
        reactPlugin: reactPluginVer,
        tsx: tsxVer,
      },
      checks: {
        vercelConfigPresent: fs.existsSync(path.resolve(ROOT_DIR, "vercel.json")),
        pythonEntrypointPresent: fs.existsSync(path.resolve(ROOT_DIR, "api/index.py")),
        requirementsPresent: fs.existsSync(path.resolve(ROOT_DIR, "requirements.txt")),
        lockfilePresent: fs.existsSync(path.resolve(ROOT_DIR, "package-lock.json")),
        hasLegacyConflicts,
      },
      manifests,
    });
  });

  // Proxy all other /api/* traffic straight to the Python + SQLite backend
  app.use("/api", proxyToPython);

  if (process.env.NODE_ENV === "production") {
    const distDir = path.resolve(ROOT_DIR, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  }

  const server = app.listen(PORT, "0.0.0.0", () => {
    console.log(`[server] API Rate Limiting Service running at http://0.0.0.0:${PORT}`);
  });

  const shutdown = () => {
    if (pythonProcess) {
      pythonProcess.kill("SIGTERM");
      pythonProcess = null;
    }
    server.close(() => process.exit(0));
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

bootstrap().catch((err) => {
  console.error("[server] Failed to start:", err);
  process.exit(1);
});
