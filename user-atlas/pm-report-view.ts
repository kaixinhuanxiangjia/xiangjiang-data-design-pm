import type { PMReport, PMSpatialLayout } from "./pm-client";

const humanize = (value: unknown) => String(value ?? "").replaceAll("complete_task", "完成任务").replaceAll("continue_research", "继续研究").replaceAll("reframe_problem", "重构问题");
const esc = (value: unknown) => humanize(value).replace(/[&<>\"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char] || char);
const evidenceMark = (text: string) => text.replace(/\[(E\d+)\]/g, '<button class="pm-evidence-chip" data-evidence="$1">[$1]</button>');

export type PMReportViewOptions = {
  sidehead: HTMLElement;
  scroll: HTMLElement;
  bottom: HTMLElement;
  onAnchor: (layout: PMSpatialLayout, index: number) => void;
  onEvidence?: (id: string, evidence: NonNullable<PMReport["evidence"]>[number] | undefined) => void;
};

export function mountPMReportView(options: PMReportViewOptions) {
  let report: PMReport | undefined;
  const render = (value: PMReport) => {
    report = value;
    const layouts = value.spatialLayout || [];
    const evidence = value.evidence || [];
    options.sidehead.innerHTML = `<div class="line"><span class="breadcrumb">✦ 设计 PM 终稿</span><div class="grow"></div><span class="pm-report-model">${value.modelGenerated === false ? "离线轨迹" : "模型统稿"}</span></div>`;
    options.scroll.innerHTML = `<div class="meta">湘江 2035 <span></span> 原生研究轨迹 <span></span> ${layouts.length || 1} 个山体</div><h1>${esc(value.title)}</h1><section class="pm-report-summary"><div class="pm-section-label">EXECUTIVE SUMMARY</div><p>${evidenceMark(esc(value.executiveSummary))}</p></section>` +
      (value.sections || []).map((section, index) => `<section class="pm-report-section"><h2><small>0${index + 1}</small>${esc(section.title)}</h2><p>${evidenceMark(esc(section.text))}</p>${section.evidenceIds?.length ? `<div class="pm-evidence-row">${section.evidenceIds.map((id) => `<button class="pm-evidence-chip" data-evidence="${esc(id)}">${esc(id)}</button>`).join("")}</div>` : ""}</section>`).join("") +
      renderLayouts(layouts) +
      (value.pmReflectionSummary ? `<section class="pm-report-section pm-reflection"><h2><small>↻</small>PM 反思与审查</h2><p>${evidenceMark(esc(value.pmReflectionSummary))}</p></section>` : "") +
      (value.fieldChecks?.length ? `<section class="pm-report-section"><h2><small>◎</small>下一步现场核验</h2><ol class="pm-field-checks">${value.fieldChecks.map((item) => `<li>${esc(item)}</li>`).join("")}</ol></section>` : "");
    options.bottom.innerHTML = `<div class="pm-report-bottom"><span>${evidence.length} 条证据 · ${layouts.reduce((sum, layout) => sum + layout.nodes.length, 0)} 个真实锚点</span><button type="button" data-pm-report="evidence">查看证据谱系　→</button></div>`;
    bind();
  };
  const renderLayouts = (layouts: PMSpatialLayout[]) => {
    if (!layouts.length) return "";
    return `<section class="pm-report-section"><h2><small>03</small>真实空间落点</h2><p>设计岗从 GIS 候选集里选出的 01 / 02 / 03 节点，点击可在三维地形上定位。</p>${layouts.map((layout) => `<div class="pm-layout"><div class="pm-layout-head"><b>${esc(layout.mountain)}</b><span>${layout.nodes.length} 个节点</span></div><div class="pm-layout-nodes">${layout.nodes.map((node, index) => `<button type="button" class="pm-layout-node" data-pm-layout="${layouts.indexOf(layout)}" data-pm-node-index="${index}"><em>${esc(node.code || String(index + 1).padStart(2, "0"))}</em><span><b>${esc(node.name)}</b><small>${esc(node.program || node.kind || "空间节点")}</small></span><i>⌖</i></button>`).join("")}</div></div>`).join("")}</section>`;
  };
  const bind = () => {
    options.scroll.querySelectorAll<HTMLButtonElement>("[data-pm-layout]").forEach((button) => {
      button.onclick = () => {
        const layout = report?.spatialLayout?.[Number(button.dataset.pmLayout)];
        if (layout) options.onAnchor(layout, Number(button.dataset.pmNodeIndex));
      };
    });
    options.scroll.querySelectorAll<HTMLButtonElement>("[data-evidence]").forEach((button) => {
      button.onclick = () => options.onEvidence?.(button.dataset.evidence || "", report?.evidence?.find((item) => item.id === button.dataset.evidence));
    });
    options.bottom.querySelector<HTMLButtonElement>("[data-pm-report=evidence]")?.addEventListener("click", () => {
      options.scroll.querySelectorAll(".pm-evidence-chip").forEach((item) => item.classList.add("revealed"));
      options.bottom.innerHTML = `<div class="pm-report-bottom"><span>证据谱系已展开</span><button type="button" data-pm-report="top">返回顶部　↑</button></div>`;
      options.bottom.querySelector("[data-pm-report=top]")?.addEventListener("click", () => options.scroll.scrollTo({ top: 0, behavior: "smooth" }));
    });
  };
  const selectAnchor = (layout: PMSpatialLayout, index: number) => {
    const layoutIndex = report?.spatialLayout?.indexOf(layout) ?? -1;
    if (layoutIndex < 0) return;
    const nodes = options.scroll.querySelectorAll<HTMLButtonElement>(`[data-pm-layout="${layoutIndex}"]`);
    nodes.forEach((node, nodeIndex) => node.classList.toggle("selected", nodeIndex === index));
    nodes[index]?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  };
  return { render, getReport: () => report, selectAnchor };
}
