"""Shift-handoff incident brief exporter (Markdown & structured JSON)."""

from __future__ import annotations

from app.models import AnalysisResponse, ExportResponse


def build_export_brief(analysis: AnalysisResponse) -> ExportResponse:
    summary = analysis.ai_summary
    exec_info = summary.execution
    check = summary.safe_next_check
    cursor_iso = analysis.cursor_ts.strftime("%Y-%m-%dT%H:%M:%SZ")
    slug_ts = analysis.cursor_ts.strftime("%H%MZ")

    md_lines = [
        f"# Incident Brief — {analysis.title}",
        "",
        "> **SIMULATED DATA NOTICE:** Generated from synthetic public-style data center telemetry. "
        "Not live production equipment data.",
        "",
        f"- **Data hall:** {analysis.data_hall}",
        f"- **Replay cursor (UTC):** `{cursor_iso}`",
        f"- **Status:** `{analysis.status_label}` — {analysis.status_reason}",
        f"- **Confidence:** `{summary.confidence}` ({summary.confidence_score}%)",
        f"- **Affected equipment:** {', '.join(summary.affected_equipment) or 'None'}",
        f"- **AI execution mode:** `{exec_info.effective_mode}` "
        f"({exec_info.total_duration_ms:.2f} ms, fallback=`{exec_info.fallback_kind}`, "
        f"citations `{exec_info.citations_verified}/{exec_info.citations_total}`)",
        f"- **Observability:** {analysis.operational_metrics.reporting_signals}/"
        f"{analysis.operational_metrics.total_signals} signals "
        f"({analysis.operational_metrics.observability_pct}%) | "
        f"**Affected racks:** {analysis.operational_metrics.affected_racks}/"
        f"{analysis.operational_metrics.total_racks}",
        "",
        "## AI Summary",
        "",
        f"**{summary.headline}**",
        "",
        summary.narrative,
        "",
        f"**Root-cause hypothesis:** {summary.root_cause_hypothesis}",
        "",
    ]

    if summary.fallback_banner:
        md_lines.extend([f"> **Fallback active:** {summary.fallback_banner}", ""])

    if analysis.causal_chain:
        md_lines.extend(["## Causal Sequence (What Changed First)", ""])
        for step in analysis.causal_chain:
            md_lines.append(
                f"{step.order}. `{step.ts.strftime('%H:%M:%SZ')}` **{step.label}** "
                f"(`{step.equipment_id}`) — {step.detail}"
            )
        md_lines.append("")

    md_lines.extend(["## Verified Evidence", ""])
    for ev in summary.evidence:
        val_txt = "MISSING" if ev.value is None else f"{ev.value:g} {ev.unit}".strip()
        mark = "verified" if ev.verified else "UNVERIFIED"
        md_lines.append(
            f"- **[{ev.id}]** `{ev.ts.strftime('%H:%M:%SZ')}` `{ev.equipment_id}` · "
            f"{ev.label}: **{val_txt}** ({ev.threshold_note}) [{mark}]"
        )

    md_lines.extend(
        [
            "",
            f"## Safe Recommended Next Check (`{check.safety_classification}`)",
            "",
            f"**{check.title}** (Onsite required: {'Yes' if check.requires_onsite else 'No'})",
            "",
            *[f"{i + 1}. {step}" for i, step in enumerate(check.steps)],
            "",
            f"- **Expected healthy:** {check.expected_healthy}",
            f"- **Do not do:** {check.do_not_do}",
            f"- **Escalation trigger:** {check.escalation_trigger}",
            "",
            "## Event Ordering Audit",
            "",
            f"- Raw packets: {analysis.ordering_audit.raw_count} | "
            f"Ordered: {analysis.ordering_audit.ordered_count}",
            f"- Out-of-order resequenced: {analysis.ordering_audit.out_of_order_count} "
            f"(max lag {analysis.ordering_audit.max_ingest_lag_ms} ms)",
            f"- Duplicates suppressed: {analysis.ordering_audit.duplicate_count}",
            f"- Snapshot hash: `{exec_info.snapshot_hash}`",
        ]
    )

    json_brief = analysis.model_dump(mode="json")

    return ExportResponse(
        scenario_id=analysis.scenario_id,
        cursor_ts=analysis.cursor_ts,
        simulated_data=True,
        filename_base=f"entangl-brief-{analysis.scenario_id}-{slug_ts}",
        markdown="\n".join(md_lines),
        json_brief=json_brief,
    )
