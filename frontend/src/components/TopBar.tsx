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
    <header className="sticky top-0 z-20 border-b border-hairline bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-3 px-4 py-2.5 lg:px-6">
        {/* Brand mark */}
        <div className="flex items-center gap-2.5 pr-2">
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
            className="shrink-0"
          >
            <rect width="24" height="24" rx="5" fill="#101820" />
            <path
              d="M4 13H8L10.5 7.5L13.5 16.5L16 11H20"
              stroke="#4DA3FF"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <div className="leading-tight">
            <div className="text-sm font-semibold tracking-tight text-ink">
              Entangl <span className="font-normal text-steel">Incident Replay</span>
            </div>
            <div className="text-[11px] text-steel">Data center telemetry forensics</div>
          </div>
        </div>

        {/* Divider */}
        <div className="hidden h-6 w-px bg-hairline sm:block" />

        {/* Scenario switcher */}
        <label className="flex items-center gap-2 text-xs text-steel">
          <span className="hidden font-medium md:inline">Scenario</span>
          <select
            aria-label="Select synthetic incident scenario"
            value={activeId}
            onChange={(e) => onSelectScenario(e.target.value)}
            className="max-w-[300px] rounded border border-hairline bg-canvas px-2.5 py-1.5 text-xs font-medium text-ink hover:border-slate-400 sm:max-w-[440px]"
          >
            {scenarios.map((s) => (
              <option key={s.id} value={s.id}>
                [{s.expected_severity}] {s.title}
              </option>
            ))}
          </select>
        </label>

        <div className="ml-auto flex items-center gap-2.5">
          {/* Unmistakable simulated-data disclosure */}
          <span
            title="All signals, alerts, and equipment states come from local synthetic JSON files — no live facility data."
            className="inline-flex items-center gap-1.5 rounded border border-amber-300 bg-amber-50 px-2.5 py-1 font-mono text-[11px] font-semibold tracking-wide text-ochre"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-ochre" />
            SIMULATED DATA
          </span>

          <button
            type="button"
            onClick={onOpenCustomJson}
            className="hidden rounded border border-hairline bg-white px-2.5 py-1.5 text-xs font-medium text-ink transition-colors hover:border-ink hover:bg-canvas md:inline-block"
          >
            Upload JSON
          </button>

          <button
            type="button"
            onClick={onCopyLink}
            disabled={exportDisabled}
            className="hidden rounded border border-hairline bg-white px-2.5 py-1.5 text-xs font-medium text-ink transition-colors hover:border-ink hover:bg-canvas disabled:opacity-50 sm:inline-block"
          >
            {linkCopied ? "Link copied" : "Copy link"}
          </button>

          <button
            type="button"
            onClick={onOpenExport}
            disabled={exportDisabled}
            className="rounded border border-hairline bg-white px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:border-ink hover:bg-canvas disabled:cursor-not-allowed disabled:opacity-50"
          >
            Export brief
          </button>
        </div>
      </div>
    </header>
  );
}
