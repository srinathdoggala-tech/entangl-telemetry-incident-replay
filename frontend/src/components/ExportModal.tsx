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
      className="fixed inset-0 z-50 flex items-center justify-center bg-graphite/50 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Export incident handoff brief"
      onClick={onClose}
    >
      <div
        className="flex max-h-[86vh] w-full max-w-3xl flex-col overflow-hidden border border-line bg-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 border-b border-line px-5 py-3.5">
          <div>
            <h2 className="text-[14px] font-semibold text-graphite">Shift-handoff incident brief</h2>
            <p className="text-[11.5px] text-muted">
              Includes simulated-data disclosure, causal chain, verified evidence, and safe next check.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-sm px-2.5 py-1 text-[12px] text-muted hover:bg-paper hover:text-graphite"
          >
            Close
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 border-b border-line bg-paper px-5 py-2">
          <div className="flex gap-5">
            {(["markdown", "json"] as const).map((fmt) => (
              <button
                key={fmt}
                type="button"
                onClick={() => setFormat(fmt)}
                className={`border-b-2 py-1 text-[11.5px] font-medium uppercase ${
                  format === fmt ? "border-graphite text-graphite" : "border-transparent text-muted hover:text-graphite"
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
              className="rounded-sm border border-line bg-surface px-3 py-1 text-[11.5px] font-medium text-graphite hover:border-graphite disabled:opacity-40"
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
              className="rounded-sm bg-graphite px-3 py-1 text-[11.5px] font-medium text-white hover:bg-cobalt disabled:opacity-40"
            >
              Download .{format === "markdown" ? "md" : "json"}
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto bg-dossier p-5">
          {loading || !data ? (
            <div className="py-12 text-center text-[12px] text-muted">Generating brief...</div>
          ) : (
            <pre className="whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-graphite">
              {text}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
}
