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
    aiRaw === "simulate_timeout" ||
    aiRaw === "simulate_hallucination" ||
    aiRaw === "live_llm"
      ? aiRaw
      : "deterministic";
  const drop =
    params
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
  const [customScenarioJson, setCustomScenarioJson] = useState<Record<string, unknown> | null>(
    null,
  );
  const [linkCopied, setLinkCopied] = useState<boolean>(false);

  const analyzeAbortRef = useRef<AbortController | null>(null);

  const { playing, setPlaying, speed, setSpeed, togglePlay } = useReplayPlayer({
    totalSteps: scenario?.timestamps.length ?? 0,
    cursorIndex,
    setCursorIndex,
    disabled: loadingScenario || !scenario,
  });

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

    const fetchDetail = customScenarioJson
      ? api.buildCustomScenario(customScenarioJson, excludeSignals)
      : api.getScenario(activeId, excludeSignals);

    fetchDetail
      .then((detail) => {
        if (!active) return;
        setScenario(detail);
        if (isScenarioSwitch || customScenarioJson) {
          const isInitialLoad = prevScenarioIdRef.current === "";
          prevScenarioIdRef.current = detail.id;
          if (isInitialLoad && initialParamsRef.current.t) {
            setCursorIndex(
              findNearestTimestampIndex(detail.timestamps, initialParamsRef.current.t),
            );
            initialParamsRef.current.t = null;
          } else if (isScenarioSwitch) {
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
  }, [activeId, excludeSignals, setPlaying, customScenarioJson]);

  useEffect(() => {
    if (!scenario || scenario.timestamps.length === 0) return;
    const cursorTs =
      scenario.timestamps[Math.min(cursorIndex, scenario.timestamps.length - 1)] ??
      scenario.end_ts;

    analyzeAbortRef.current?.abort();
    const controller = new AbortController();
    analyzeAbortRef.current = controller;
    setLoadingAnalysis(true);

    const fetchAnalysis = customScenarioJson
      ? api.analyzeCustomScenario(
          customScenarioJson,
          {
            cursor_ts: cursorTs,
            exclude_signals: excludeSignals,
            ai_mode: aiMode,
            timeout_ms: 800,
          },
          controller.signal,
        )
      : api.analyzeScenario(
          scenario.id,
          {
            cursor_ts: cursorTs,
            exclude_signals: excludeSignals,
            ai_mode: aiMode,
            timeout_ms: 800,
          },
          controller.signal,
        );

    fetchAnalysis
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
  }, [scenario, cursorIndex, excludeSignals, aiMode, customScenarioJson]);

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
    setCustomScenarioJson(null);
    setExcludeSignals([]);
    setAiMode("deterministic");
    setActiveId(id);
  };

  const handleLoadCustomIntoWorkbench = async (jsonPayload: Record<string, unknown>) => {
    const detail = await api.buildCustomScenario(jsonPayload, []);
    setPlaying(false);
    setExcludeSignals([]);
    setAiMode("deterministic");
    setSelectedEquipmentId(null);
    setHighlightedEventId(null);
    prevScenarioIdRef.current = detail.id;
    setCustomScenarioJson(jsonPayload);
    setScenario(detail);
    setCursorIndex(pickInitialCursorIndex(detail));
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
    setCursorIndex(findNearestTimestampIndex(scenario.timestamps, item.ts));
    setHighlightedEventId(item.event_id);
    setSelectedEquipmentId(item.equipment_id);
  };

  const handleJumpToTimelineEntry = (entry: TimelineEntry) => {
    if (!scenario) return;
    setPlaying(false);
    setCursorIndex(findNearestTimestampIndex(scenario.timestamps, entry.ts));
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
    <div className="min-h-screen bg-paper text-graphite">
      <TopBar
        scenarios={
          customScenarioJson && scenario
            ? [
                {
                  id: scenario.id,
                  title: `Custom: ${scenario.title}`,
                  subtitle: scenario.subtitle,
                  facility: scenario.facility,
                  data_hall: scenario.data_hall,
                  operational_question: scenario.operational_question,
                  simulated_data: true,
                  expected_severity: scenario.expected_severity,
                  start_ts: scenario.start_ts,
                  end_ts: scenario.end_ts,
                  event_count: scenario.ordering_audit.ordered_count,
                  equipment_count: scenario.equipment.length,
                  signal_count: scenario.signals.length,
                  out_of_order_count: scenario.ordering_audit.out_of_order_count,
                  duplicate_count: scenario.ordering_audit.duplicate_count,
                  missing_event_count: 0,
                  fingerprint_sha256: scenario.fingerprint_sha256,
                },
                ...scenarios,
              ]
            : scenarios
        }
        activeId={customScenarioJson && scenario ? scenario.id : activeId}
        onSelectScenario={handleSelectScenario}
        onOpenExport={() => void handleOpenExport()}
        onOpenCustomJson={() => setCustomJsonOpen(true)}
        onCopyLink={() => void handleCopyLink()}
        linkCopied={linkCopied}
        exportDisabled={!analysis || Boolean(customScenarioJson)}
      />

      {error && (
        <div
          role="alert"
          className="border-b border-crit/30 bg-surface px-4 py-2.5 text-[12px] text-crit lg:px-6"
        >
          <div className="mx-auto flex max-w-[1600px] items-center justify-between gap-3">
            <span>{error}</span>
            <button type="button" onClick={() => setError(null)} className="font-medium underline">
              Dismiss
            </button>
          </div>
        </div>
      )}

      {loadingScenario || !scenario ? (
        <div className="mx-auto max-w-[1600px] px-6 py-24 text-center font-mono text-[12px] text-muted">
          Loading synthetic telemetry replay...
        </div>
      ) : (
        <main>
          {/* Full-bleed replay transport header */}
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

          {/* Full-bleed architectural KPI ledger + causal chain */}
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

          {/* Full-bleed unified split workbench — ONE clean hairline divider */}
          <div className="mx-auto grid max-w-[1600px] border-l border-r border-line bg-surface lg:grid-cols-12">
            <div className="min-w-0 lg:col-span-7 xl:col-span-8 lg:border-r lg:border-line">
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

            <div className="min-w-0 border-t border-line lg:col-span-5 lg:border-t-0 xl:col-span-4">
              {analysis ? (
                <AiSummaryPanel
                  summary={analysis.ai_summary}
                  onJumpToEvidence={handleJumpToEvidence}
                  highlightedEventId={highlightedEventId}
                />
              ) : (
                <div className="px-6 py-16 text-center font-mono text-[12px] text-muted">
                  Analyzing snapshot...
                </div>
              )}
            </div>
          </div>

          {/* Full-bleed evidence & ordering ledger */}
          {analysis && (
            <WorkbenchTabs
              analysis={analysis}
              selectedEquipmentId={selectedEquipmentId}
              onClearEquipmentFilter={() => setSelectedEquipmentId(null)}
              highlightedEventId={highlightedEventId}
              onJumpToTimelineEntry={handleJumpToTimelineEntry}
            />
          )}

          {/* Quiet engineering footer */}
          <footer className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-2 px-4 py-4 text-[11px] text-muted lg:px-6">
            <span>{scenario.data_disclaimer}</span>
            <span className="font-mono tabular">
              sha256:{scenario.fingerprint_sha256} · FastAPI + React · local JSON replay
            </span>
          </footer>
        </main>
      )}

      {exportOpen && (
        <ExportModal
          data={exportData}
          loading={exportLoading}
          onClose={() => setExportOpen(false)}
        />
      )}

      {customJsonOpen && (
        <CustomJsonModal
          onClose={() => setCustomJsonOpen(false)}
          onLoadIntoWorkbench={handleLoadCustomIntoWorkbench}
        />
      )}
    </div>
  );
}
