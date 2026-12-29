import type {
  AnalysisResponse,
  AnalyzeRequest,
  ExportResponse,
  ScenarioDetail,
  ScenarioSummary,
} from "./types";

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const body = (await res.json()) as { detail?: string };
      if (body.detail) detail = body.detail;
    } catch {
      // keep default status text
    }
    throw new Error(detail);
  }
  return (await res.json()) as T;
}

export const api = {
  listScenarios(): Promise<ScenarioSummary[]> {
    return fetchJson<ScenarioSummary[]>("/api/scenarios");
  },

  getScenario(scenarioId: string, excludeSignals: string[] = []): Promise<ScenarioDetail> {
    const params = excludeSignals.length
      ? `?exclude_signals=${encodeURIComponent(excludeSignals.join(","))}`
      : "";
    return fetchJson<ScenarioDetail>(`/api/scenarios/${encodeURIComponent(scenarioId)}${params}`);
  },

  analyzeScenario(
    scenarioId: string,
    body: AnalyzeRequest,
    signal?: AbortSignal,
  ): Promise<AnalysisResponse> {
    return fetchJson<AnalysisResponse>(
      `/api/scenarios/${encodeURIComponent(scenarioId)}/analyze`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal,
      },
    );
  },

  exportBrief(scenarioId: string, body: AnalyzeRequest): Promise<ExportResponse> {
    return fetchJson<ExportResponse>(
      `/api/scenarios/${encodeURIComponent(scenarioId)}/export`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      },
    );
  },

  getCustomTemplate(): Promise<Record<string, unknown>> {
    return fetchJson<Record<string, unknown>>("/api/scenarios/template");
  },

  buildCustomScenario(
    scenarioJson: Record<string, unknown>,
    excludeSignals: string[] = [],
  ): Promise<ScenarioDetail> {
    return fetchJson<ScenarioDetail>("/api/scenarios/build-custom", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        scenario: scenarioJson,
        exclude_signals: excludeSignals,
      }),
    });
  },

  analyzeCustomScenario(
    scenarioJson: Record<string, unknown>,
    opts?: {
      cursor_ts?: string;
      exclude_signals?: string[];
      ai_mode?: AnalyzeRequest["ai_mode"];
      timeout_ms?: number;
    },
    signal?: AbortSignal,
  ): Promise<AnalysisResponse> {
    return fetchJson<AnalysisResponse>("/api/scenarios/analyze-custom", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        scenario: scenarioJson,
        cursor_ts: opts?.cursor_ts ?? null,
        exclude_signals: opts?.exclude_signals ?? [],
        ai_mode: opts?.ai_mode ?? "deterministic",
        timeout_ms: opts?.timeout_ms ?? 800,
      }),
      signal,
    });
  },
};
