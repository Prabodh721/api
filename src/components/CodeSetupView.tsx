import { useEffect, useState } from "react";
import { Check, Copy, FileCode2, FolderTree, Terminal } from "lucide-react";
import { fetchSourceFiles } from "../api/rateLimitApi";
import type { SourceFileEntry } from "../types/rateLimit";

export function CodeSetupView() {
  const [files, setFiles] = useState<SourceFileEntry[]>([]);
  const [selectedFile, setSelectedFile] = useState<string>("app.py");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    fetchSourceFiles()
      .then((loaded) => {
        setFiles(loaded);
        if (loaded.length > 0) {
          setSelectedFile(loaded[0].name);
        }
      })
      .catch(() => {
        setFiles([]);
      });
  }, []);

  const currentFile = files.find((f) => f.name === selectedFile);

  const handleCopy = async () => {
    if (!currentFile) return;
    await navigator.clipboard.writeText(currentFile.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-100">
          Architecture, Source Code &amp; Local Setup
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Complete Python 3, Flask, and SQLite source files plus step-by-step instructions to run locally on your laptop.
        </p>
      </div>

      {/* Top Row: Folder Structure & Run Commands */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-5 rounded-xl border border-slate-800/80 bg-[#101624] p-6">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100 mb-3">
            <FolderTree className="h-4 w-4 text-blue-400" />
            <span>Project Folder Structure</span>
          </div>
          <pre className="rounded-lg border border-slate-800/80 bg-[#070B12] p-4 font-mono text-xs leading-relaxed text-slate-300 overflow-x-auto">
{`api-rate-limiting-service/
├── app.py              # Flask REST API + Dashboard host
├── rate_limiter.py     # SQLite rolling-window engine
├── dev_python_api.py   # Stdlib Python fallback server
├── rate_limit.db       # SQLite database (auto-created)
├── requirements.txt    # Flask>=3.0.0
├── README.md           # Installation & test guide
├── server.ts           # Vite dev proxy for live preview
├── index.html          # Frontend HTML entry
└── src/                # Interactive dashboard components`}
          </pre>
        </div>

        <div className="lg:col-span-7 rounded-xl border border-slate-800/80 bg-[#101624] p-6 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Terminal className="h-4 w-4 text-violet-400" />
            <span>Local Laptop Execution Commands (Flask + SQLite)</span>
          </div>

          <div className="space-y-3 text-xs text-slate-300">
            <div>
              <div className="font-medium text-slate-400 mb-1">
                1. Install Python dependency &amp; build the dashboard
              </div>
              <pre className="rounded-lg border border-slate-800/80 bg-[#070B12] p-3 font-mono text-xs text-emerald-300 overflow-x-auto">
{`pip install -r requirements.txt
npm install && npm run build`}
              </pre>
            </div>

            <div>
              <div className="font-medium text-slate-400 mb-1">
                2. Start the Flask backend on http://127.0.0.1:5000
              </div>
              <pre className="rounded-lg border border-slate-800/80 bg-[#070B12] p-3 font-mono text-xs text-blue-300 overflow-x-auto">
{`python app.py`}
              </pre>
            </div>

            <div>
              <div className="font-medium text-slate-400 mb-1">
                3. Test directly with curl or Postman
              </div>
              <pre className="rounded-lg border border-slate-800/80 bg-[#070B12] p-3 font-mono text-xs text-slate-300 overflow-x-auto">
{`curl -i -H "X-User-ID: user1" http://127.0.0.1:5000/api/data`}
              </pre>
            </div>
          </div>
        </div>
      </div>

      {/* Source File Browser */}
      <section className="rounded-xl border border-slate-800/80 bg-[#101624] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 px-6 py-3.5">
          <div className="flex items-center gap-2 overflow-x-auto">
            <FileCode2 className="h-4 w-4 text-blue-400 shrink-0" />
            {files.map((f) => (
              <button
                key={f.name}
                type="button"
                onClick={() => setSelectedFile(f.name)}
                className={`rounded-md px-3 py-1.5 font-mono text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  selectedFile === f.name
                    ? "bg-slate-800 text-slate-100"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {f.name}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleCopy}
            disabled={!currentFile}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 whitespace-nowrap"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? "Copied" : "Copy File"}</span>
          </button>
        </div>

        <div className="max-h-[540px] overflow-auto bg-[#070B12] p-6">
          <pre className="font-mono text-xs leading-relaxed text-slate-200">
            {currentFile ? currentFile.content : "Loading source file..."}
          </pre>
        </div>
      </section>
    </div>
  );
}
