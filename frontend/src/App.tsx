import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api/client";
import type {
  AiMode,
  AnalysisResponse,
  EvidenceItem,
  ExportResponse,
  ScenarioDetail,
  ScenarioSummary,
  TimelineEntry,
} from "./api/types";
import { AiSummaryPanel } from "./components/AiSummaryPanel";
import { CustomJsonModal } from "./components/CustomJsonModal";
import { ExportModal } from "./components/ExportModal";
import { HallSchematic } from "./components/HallSchematic";
import { OperationalStrip } from "./components/OperationalStrip";
import { ReplayControls } from "./components/ReplayControls";
import { TelemetryCharts } from "./components/TelemetryCharts";
import { TopBar } from "./components/TopBar";
import { WorkbenchTabs } from "./components/WorkbenchTabs";
import { useReplayPlayer } from "./hooks/useReplayPlayer";
import { findNearestTimestampIndex } from "./lib/chartScale";

function readInitialUrlParams() {
  const params = new URLSearchParams(window.location.search);
  const scenario = params.get("scenario") ?? "";
  const t = params.get("t");
  const aiRaw = params.get("ai");
  const ai: AiMode =
    aiRaw === "simulate_timeout" || aiRaw === "live_llm" ? aiRaw : "deterministic";
  const drop = params
    .get("drop")
    ?.split(",")
    .map((s) => s.trim())
    .filter(Boolean) ?? [];
  return { scenario, t, ai, drop };
}

function pickInitialCursorIndex(detail: ScenarioDetail): number {
  const preferredById: Record<string, string> = {
    "crac04-cooling-failure": "blower_trip",
    "missing-signal-degraded": "warm_blind",
    "hall-a-healthy-control": "steady",
  };
  const preferred = preferredById[detail.id];
  const milestone = detail.milestones.find((m) => m.id === preferred) ?? detail.milestones[0];
  if (milestone) {
    return findNearestTimestampIndex(detail.timestamps, milestone.ts);
  }
  return Math.max(0, detail.timestamps.length - 1);
}

export default function App() {
  const initialParamsRef = useRef(readInitialUrlParams());
  const [scenarios, setScenarios] = useState<ScenarioSummary[]>([]);
  const [activeId, setActiveId] = useState<string>("");
  const [scenario, setScenario] = useState<ScenarioDetail | null>(null);
  const [analysis, setAnalysis] = useState<AnalysisResponse | null>(null);
  const [cursorIndex, setCursorIndex] = useState<number>(0);
  const [aiMode, setAiMode] = useState<AiMode>(initialParamsRef.current.ai);
  const [excludeSignals, setExcludeSignals] = useState<string[]>(initialParamsRef.current.drop);
  const [selectedEquipmentId, setSelectedEquipmentId] = useState<string | null>(null);
  const [highlightedEventId, setHighlightedEventId] = useState<string | null>(null);
  const [loadingScenario, setLoadingScenario] = useState<boolean>(true);
  const [loadingAnalysis, setLoadingAnalysis] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState<boolean>(false);
  const [exportLoading, setExportLoading] = useState<boolean>(false);
  const [exportData, setExportData] = useState<ExportResponse | null>(null);
  const [customJsonOpen, setCustomJsonOpen] = useState<boolean>(false);
  const [linkCopied, setLinkCopied] = useState<boolean>(false);

  const analyzeAbortRef = useRef<AbortController | null>(null);

  const { playing, setPlaying, speed, setSpeed, togglePlay } = useReplayPlayer({
    totalSteps: scenario?.timestamps.length ?? 0,
    cursorIndex,
    setCursorIndex,
    disabled: loadingScenario || !scenario,
  });

  // Load scenario catalog once on startup.
  useEffect(() => {
    let active = true;
    api
      .listScenarios()
      .then((list) => {
        if (!active) return;
        setScenarios(list);
        if (list.length > 0) {
          const requested = initialParamsRef.current.scenario;
          const match = list.find((s) => s.id === requested);
          setActiveId(match ? match.id : list[0].id);
        } else {
          setError("No synthetic scenario JSON files found in backend/data/scenarios.");
          setLoadingScenario(false);
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(`Failed to load scenario list: ${String(err)}`);
        setLoadingScenario(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Load scenario detail whenever activeId or injected fault exclusions change.
  const prevScenarioIdRef = useRef<string>("");
  useEffect(() => {
    if (!activeId) return;
    let active = true;
    const isScenarioSwitch = prevScenarioIdRef.current !== activeId;
    if (isScenarioSwitch) {
      setLoadingScenario(true);
      setPlaying(false);
      setSelectedEquipmentId(null);
      setHighlightedEventId(null);
    }
    setError(null);

    api
      .getScenario(activeId, excludeSignals)
      .then((detail) => {
        if (!active) return;
        setScenario(detail);
        if (isScenarioSwitch) {
          const isInitialLoad = prevScenarioIdRef.current === "";
          prevScenarioIdRef.current = activeId;
          if (isInitialLoad && initialParamsRef.current.t) {
            setCursorIndex(
              findNearestTimestampIndex(detail.timestamps, initialParamsRef.current.t),
            );
            initialParamsRef.current.t = null;
          } else {
            setCursorIndex(pickInitialCursorIndex(detail));
          }
        }
        setLoadingScenario(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(`Failed to load scenario '${activeId}': ${String(err)}`);
        setLoadingScenario(false);
      });

    return () => {
      active = false;
    };
  }, [activeId, excludeSignals, setPlaying]);

  // Point-in-time analysis (cancels stale requests during rapid scrubbing).
  useEffect(() => {
    if (!scenario || scenario.timestamps.length === 0) return;
    const cursorTs =
      scenario.timestamps[Math.min(cursorIndex, scenario.timestamps.length - 1)] ??
      scenario.end_ts;

    analyzeAbortRef.current?.abort();
    const controller = new AbortController();
    analyzeAbortRef.current = controller;
    setLoadingAnalysis(true);

    api
      .analyzeScenario(
        scenario.id,
        {
          cursor_ts: cursorTs,
          exclude_signals: excludeSignals,
          ai_mode: aiMode,
          timeout_ms: 800,
        },
        controller.signal,
      )
      .then((res) => {
        if (controller.signal.aborted) return;
        setAnalysis(res);
        setLoadingAnalysis(false);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setError(`Analysis request failed: ${String(err)}`);
        setLoadingAnalysis(false);
      });

    return () => {
      controller.abort();
    };
  }, [scenario, cursorIndex, excludeSignals, aiMode]);

  // Keep shareable deep-link URL in sync without cluttering history.
  useEffect(() => {
    if (!scenario || scenario.timestamps.length === 0) return;
    const cursorTs = scenario.timestamps[Math.min(cursorIndex, scenario.timestamps.length - 1)];
    const params = new URLSearchParams();
    params.set("scenario", scenario.id);
    if (cursorTs) params.set("t", cursorTs);
    if (aiMode !== "deterministic") params.set("ai", aiMode);
    if (excludeSignals.length > 0) params.set("drop", excludeSignals.join(","));
    window.history.replaceState(null, "", `${window.location.pathname}?${params.toString()}`);
  }, [scenario, cursorIndex, aiMode, excludeSignals]);

  const handleCopyLink = async () => {
    await navigator.clipboard.writeText(window.location.href);
    setLinkCopied(true);
    window.setTimeout(() => setLinkCopied(false), 1800);
  };

  const handleSelectScenario = (id: string) => {
    setExcludeSignals([]);
    setAiMode("deterministic");
    setActiveId(id);
  };

  const handleChangeCursor = useCallback(
    (idx: number) => {
      setPlaying(false);
      setCursorIndex(idx);
    },
    [setPlaying],
  );

  const handleToggleExcludeSignal = (signalKey: string) => {
    setExcludeSignals((prev) =>
      prev.includes(signalKey) ? prev.filter((k) => k !== signalKey) : [...prev, signalKey],
    );
  };

  const handleJumpToEvidence = (item: EvidenceItem) => {
    if (!scenario) return;
    setPlaying(false);
    const idx = findNearestTimestampIndex(scenario.timestamps, item.ts);
    setCursorIndex(idx);
    setHighlightedEventId(item.event_id);
    setSelectedEquipmentId(item.equipment_id);
  };

  const handleJumpToTimelineEntry = (entry: TimelineEntry) => {
    if (!scenario) return;
    setPlaying(false);
    const idx = findNearestTimestampIndex(scenario.timestamps, entry.ts);
    setCursorIndex(idx);
    setHighlightedEventId(entry.event_id);
  };

  const handleOpenExport = async () => {
    if (!scenario) return;
    setExportOpen(true);
    setExportLoading(true);
    setExportData(null);
    const cursorTs = scenario.timestamps[cursorIndex] ?? scenario.end_ts;
    try {
      const brief = await api.exportBrief(scenario.id, {
        cursor_ts: cursorTs,
        exclude_signals: excludeSignals,
        ai_mode: aiMode,
        timeout_ms: 800,
      });
      setExportData(brief);
    } catch (err) {
      setError(`Failed to generate export brief: ${String(err)}`);
      setExportOpen(false);
    } finally {
      setExportLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <TopBar
        scenarios={scenarios}
        activeId={activeId}
        onSelectScenario={handleSelectScenario}
        onOpenExport={() => void handleOpenExport()}
        onOpenCustomJson={() => setCustomJsonOpen(true)}
        onCopyLink={() => void handleCopyLink()}
        linkCopied={linkCopied}
        exportDisabled={!analysis}
      />

      <main className="mx-auto max-w-[1440px] space-y-4 px-4 py-4 lg:px-6">
        {error && (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-crimson"
          >
            <span>{error}</span>
            <button
              type="button"
              onClick={() => setError(null)}
              className="font-semibold underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {loadingScenario || !scenario ? (
          <div className="panel px-6 py-16 text-center text-sm text-steel">
            Loading synthetic telemetry scenario from local JSON...
          </div>
        ) : (
          <>
            {/* Concise operational question context */}
            <div className="flex flex-wrap items-baseline justify-between gap-2 px-0.5 text-xs text-steel">
              <p className="max-w-4xl">
                <strong className="font-semibold text-ink">Operational question: </strong>
                {scenario.operational_question}
              </p>
              <span className="font-mono text-[10px] text-steel">
                SHA-256: {scenario.fingerprint_sha256}
              </span>
            </div>

            <ReplayControls
              scenario={scenario}
              analysis={analysis}
              cursorIndex={cursorIndex}
              onChangeCursor={handleChangeCursor}
              playing={playing}
              onTogglePlay={togglePlay}
              speed={speed}
              onChangeSpeed={setSpeed}
              aiMode={aiMode}
              onChangeAiMode={setAiMode}
              excludeSignals={excludeSignals}
              onToggleExcludeSignal={handleToggleExcludeSignal}
              loadingAnalysis={loadingAnalysis}
            />

            {analysis && (
              <OperationalStrip
                analysis={analysis}
                highlightedEventId={highlightedEventId}
                onJumpToCausalStep={(step) => {
                  setPlaying(false);
                  setCursorIndex(findNearestTimestampIndex(scenario.timestamps, step.ts));
                  setHighlightedEventId(step.event_id);
                  setSelectedEquipmentId(step.equipment_id);
                }}
              />
            )}

            {/* Primary split cockpit */}
            <div className="grid gap-4 lg:grid-cols-12">
              <div className="space-y-4 lg:col-span-7 xl:col-span-8">
                <HallSchematic
                  dataHall={scenario.data_hall}
                  equipment={analysis?.equipment_states ?? []}
                  selectedEquipmentId={selectedEquipmentId}
                  onSelectEquipment={setSelectedEquipmentId}
                />
                <TelemetryCharts
                  scenario={scenario}
                  cursorIndex={cursorIndex}
                  onSelectIndex={handleChangeCursor}
                  highlightedEventId={highlightedEventId}
                  evidence={analysis?.ai_summary.evidence ?? []}
                />
              </div>

              <div className="lg:col-span-5 xl:col-span-4">
                {analysis ? (
                  <AiSummaryPanel
                    summary={analysis.ai_summary}
                    onJumpToEvidence={handleJumpToEvidence}
                    highlightedEventId={highlightedEventId}
                  />
                ) : (
                  <div className="panel px-4 py-12 text-center text-xs text-steel">
                    Analyzing telemetry snapshot...
                  </div>
                )}
              </div>
            </div>

            {/* Bottom evidence workbench */}
            {analysis && (
              <WorkbenchTabs
                analysis={analysis}
                selectedEquipmentId={selectedEquipmentId}
                onClearEquipmentFilter={() => setSelectedEquipmentId(null)}
                highlightedEventId={highlightedEventId}
                onJumpToTimelineEntry={handleJumpToTimelineEntry}
              />
            )}

            <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-3 pb-4 text-[11px] text-steel">
              <span>{scenario.data_disclaimer}</span>
              <span className="font-mono">
                FastAPI + React · Local JSON replay · Zero external DB required
              </span>
            </footer>
          </>
        )}
      </main>

      {exportOpen && (
        <ExportModal
          data={exportData}
          loading={exportLoading}
          onClose={() => setExportOpen(false)}
        />
      )}

      {customJsonOpen && <CustomJsonModal onClose={() => setCustomJsonOpen(false)} />}
    </div>
  );
}
