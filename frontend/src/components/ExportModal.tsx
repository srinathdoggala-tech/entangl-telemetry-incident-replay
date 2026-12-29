import { useState } from "react";
import type { ExportResponse } from "../api/types";

interface ExportModalProps {
  data: ExportResponse | null;
  loading: boolean;
  onClose: () => void;
}

function downloadFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function ExportModal({ data, loading, onClose }: ExportModalProps) {
  const [format, setFormat] = useState<"markdown" | "json">("markdown");
  const [copied, setCopied] = useState(false);

  const text = data
    ? format === "markdown"
      ? data.markdown
      : JSON.stringify(data.json_brief, null, 2)
    : "";

  const handleCopy = async () => {
    if (!text) return;
    await navigator.clipboard.writeText(text);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Export incident handoff brief"
      onClick={onClose}
    >
      <div
        className="panel flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="panel-header flex items-center justify-between gap-2 px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-ink">Shift-handoff incident brief</h2>
            <p className="text-[11px] text-steel">
              Includes simulated-data label, verified citations, execution telemetry, and safe next check.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-hairline px-2.5 py-1 text-xs text-steel hover:bg-canvas hover:text-ink"
          >
            Close
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline bg-canvas px-4 py-2">
          <div className="flex gap-1">
            {(["markdown", "json"] as const).map((fmt) => (
              <button
                key={fmt}
                type="button"
                onClick={() => setFormat(fmt)}
                className={`rounded px-2.5 py-1 text-xs font-medium uppercase ${
                  format === fmt ? "bg-ink text-white" : "text-steel hover:bg-white hover:text-ink"
                }`}
              >
                {fmt}
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={!data}
              onClick={() => void handleCopy()}
              className="rounded border border-hairline bg-white px-3 py-1 text-xs font-medium text-ink hover:bg-canvas disabled:opacity-50"
            >
              {copied ? "Copied" : "Copy"}
            </button>
            <button
              type="button"
              disabled={!data}
              onClick={() => {
                if (!data) return;
                downloadFile(
                  `${data.filename_base}.${format === "markdown" ? "md" : "json"}`,
                  text,
                  format === "markdown" ? "text/markdown" : "application/json",
                );
              }}
              className="rounded bg-cobalt px-3 py-1 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            >
              Download .{format === "markdown" ? "md" : "json"}
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto bg-[#FAFBFD] p-4">
          {loading || !data ? (
            <div className="py-12 text-center text-xs text-steel">Generating brief...</div>
          ) : (
            <pre className="whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-ink">
              {text}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
}
