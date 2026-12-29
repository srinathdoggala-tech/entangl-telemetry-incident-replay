import type { ScenarioSummary } from "../api/types";

interface TopBarProps {
  scenarios: ScenarioSummary[];
  activeId: string;
  onSelectScenario: (id: string) => void;
  onOpenExport: () => void;
  onOpenCustomJson: () => void;
  onCopyLink: () => void;
  linkCopied: boolean;
  exportDisabled: boolean;
}

export function TopBar({
  scenarios,
  activeId,
  onSelectScenario,
  onOpenExport,
  onOpenCustomJson,
  onCopyLink,
  linkCopied,
  exportDisabled,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-surface/95 backdrop-blur-sm">
      <div className="mx-auto flex h-12 max-w-[1600px] items-center gap-3 px-4 lg:px-6">
        {/* Sharp monochrome instrument brand mark */}
        <div className="flex shrink-0 items-center gap-2">
          <span className="flex h-5 w-5 items-center justify-center bg-graphite">
            <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="M1 8.5H4L6 3L9 13L11.5 7.5H15"
                stroke="#FFFFFF"
                strokeWidth="1.8"
                strokeLinecap="square"
              />
            </svg>
          </span>
          <span className="text-[13px] font-semibold tracking-tight text-graphite">Entangl</span>
          <span className="hidden font-mono text-[11px] text-muted sm:inline">/</span>
          <span className="hidden text-[12px] text-muted sm:inline">Incident replay</span>
        </div>

        <div className="h-4 w-px bg-line" />

        {/* Quiet inline scenario picker */}
        <select
          aria-label="Select synthetic incident scenario"
          value={activeId}
          onChange={(e) => onSelectScenario(e.target.value)}
          className="min-w-0 max-w-[230px] flex-1 truncate rounded-sm border border-transparent bg-transparent px-2 py-1 text-[12.5px] font-medium text-graphite hover:border-line hover:bg-paper sm:max-w-[390px]"
        >
          {scenarios.map((s) => (
            <option key={s.id} value={s.id}>
              {s.data_hall} — {s.title}
            </option>
          ))}
        </select>

        <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2">
          <span
            title="Synthetic local JSON telemetry — no live facility or proprietary customer data."
            className="hidden items-center gap-1.5 pr-2 font-mono text-[10.5px] font-medium text-warn lg:inline-flex"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-warn" />
            Simulated data
          </span>

          <div className="hidden h-4 w-px bg-line lg:block" />

          <button
            type="button"
            onClick={onOpenCustomJson}
            className="hidden rounded-sm px-2.5 py-1 text-[12px] font-medium text-ink2 transition-colors hover:bg-paper hover:text-graphite md:inline-block"
          >
            Upload JSON
          </button>

          <button
            type="button"
            onClick={onCopyLink}
            disabled={exportDisabled}
            className="hidden rounded-sm px-2.5 py-1 text-[12px] font-medium text-ink2 transition-colors hover:bg-paper hover:text-graphite disabled:opacity-40 sm:inline-block"
          >
            {linkCopied ? "Copied" : "Copy link"}
          </button>

          <button
            type="button"
            onClick={onOpenExport}
            disabled={exportDisabled}
            className="rounded-sm bg-graphite px-3 py-1 text-[12px] font-medium text-white transition-colors hover:bg-cobalt disabled:opacity-40"
          >
            Export brief
          </button>
        </div>
      </div>
    </header>
  );
}
