import type { PMDiagnosis, PMEvent, PMReport, PMSpatialLayout, PMTask } from "./pm-client";

const escapeHTML = (value: unknown) => String(value ?? "").replace(/[&<>\"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char] || char);
const icon = (kind: string) => kind === "设计" ? "◇" : kind === "评估" ? "△" : "○";

export type PMGraphOptions = {
  onDirection: (directionId: string) => void;
  onReport: (report: PMReport) => void;
  onLayout?: (layout: PMSpatialLayout) => void;
  onReplay: (file: string) => void;
};

export function mountPMGraph(options: PMGraphOptions) {
  const panel = document.createElement("section");
  panel.id = "pm-graph-panel";
  panel.setAttribute("aria-label", "设计 PM 研究图谱");
  panel.innerHTML = `
    <div class="pm-panel-head"><div><span class="pm-kicker">DESIGN PM</span><h2>研究编排</h2></div><div class="pm-head-actions"><button type="button" data-pm="replay" title="加载真实研究轨迹">回放</button><button type="button" data-pm-size="compact">小</button><button type="button" data-pm-size="standard">中</button><button type="button" data-pm-size="wide">大</button><button type="button" data-pm="collapse" aria-label="收起研究图谱">−</button></div></div>
    <div class="pm-panel-body"><div class="pm-resize-handle" title="拖动调整宽度"></div>
      <div class="pm-live"><span class="pm-pulse"></span><b data-pm-status>等待问题</b><small data-pm-round></small></div>
      <div class="pm-question" data-pm-question>输入问题后，PM 会先判断意图和研究深度</div>
      <div class="pm-graph-tools"><button type="button" data-pm-zoom="out">−</button><button type="button" data-pm-zoom="fit">适应</button><button type="button" data-pm-zoom="in">＋</button><span>滚轮缩放 · 拖动调宽</span></div><div class="pm-graph" data-pm-graph>
        <div class="pm-node pm-node-pm active"><i>✦</i><div><b>设计 PM</b><small>问题理解 · 方法决策</small></div></div>
        <div class="pm-connector"></div><div class="pm-node pm-node-muted"><i>↳</i><div><b>等待动态任务编排</b><small>研究 · 设计 · 评估</small></div></div>
      </div>
      <div class="pm-direction-wrap" data-pm-directions hidden><div class="pm-section-label">选择一个研究方向</div><div data-pm-direction-list></div></div>
      <div class="pm-detail" data-pm-detail hidden></div>
      <div class="pm-replay-menu" data-pm-replays hidden><button type="button" data-pm-file="yuelu-hnu-fusion">岳麓山 × 湖南大学</button><button type="button" data-pm-file="concert-siting-11hills">十一山演唱会选址</button></div>
    </div>`;
  document.querySelector("main")?.append(panel);
  const status = panel.querySelector<HTMLElement>("[data-pm-status]")!;
  const round = panel.querySelector<HTMLElement>("[data-pm-round]")!;
  const question = panel.querySelector<HTMLElement>("[data-pm-question]")!;
  const graph = panel.querySelector<HTMLElement>("[data-pm-graph]")!;
  const directions = panel.querySelector<HTMLElement>("[data-pm-directions]")!;
  const directionList = panel.querySelector<HTMLElement>("[data-pm-direction-list]")!;
  const detail = panel.querySelector<HTMLElement>("[data-pm-detail]")!;
  const replays = panel.querySelector<HTMLElement>("[data-pm-replays]")!;
  let diagnosis: PMDiagnosis | undefined;
  let lastQuestion = "";
  let busy = false;
  let graphScale = 1;
  const applyGraphScale = () => { graph.style.transform = `scale(${graphScale})`; graph.style.transformOrigin = "top center"; graph.style.marginBottom = graphScale > 1 ? `${Math.round((graphScale - 1) * 120)}px` : "0"; };
  const setStatus = (value: string, tone = "") => {
    status.textContent = value;
    status.dataset.tone = tone;
  };
  const createNode = (label: string, sub: string, group: string, state = "") => {
    const node = document.createElement("div");
    node.className = `pm-node pm-node-${group} ${state}`;
    node.dataset.pmNode = label;
    node.innerHTML = `<i>${icon(group)}</i><div><b>${escapeHTML(label)}</b><small>${escapeHTML(sub)}</small></div><span class="pm-node-state"></span>`;
    return node;
  };
  const showDetail = (title: string, body: string) => {
    detail.hidden = false;
    detail.innerHTML = `<div class="pm-detail-head"><b>${escapeHTML(title)}</b><button type="button" data-pm="detail-close">收起</button></div><div class="pm-detail-text">${body}</div>`;
  };
  const renderDirections = (value: PMDiagnosis) => {
    directions.hidden = false;
    directionList.innerHTML = value.directions.map((item) => `<button type="button" class="pm-direction" data-pm-direction="${escapeHTML(item.id)}"><span>${escapeHTML(item.label)}</span><small>${escapeHTML(item.rationale)}<br>${escapeHTML(item.reframedGoal)}</small><em>开始这条路径　→</em></button>`).join("");
    directionList.querySelectorAll<HTMLButtonElement>("[data-pm-direction]").forEach((button) => {
      button.onclick = () => {
        directionList.querySelectorAll(".pm-direction").forEach((item) => item.classList.remove("selected"));
        button.classList.add("selected");
        options.onDirection(button.dataset.pmDirection || "");
        setStatus("正在执行研究链", "active");
      };
    });
  };
  const showPlan = (tasks: PMTask[]) => {
    graph.innerHTML = `<div class="pm-node pm-node-pm active"><i>✦</i><div><b>设计 PM</b><small>已完成问题诊断与方法决策</small></div><span class="pm-node-state">✓</span></div><div class="pm-connector"></div>`;
    tasks.forEach((task, index) => {
      graph.append(createNode(task.role, `${task.group} · ${task.tools.join(" / ") || "知识库"}`, task.group, index === 0 ? "active" : ""));
      if (index < tasks.length - 1) { const line = document.createElement("div"); line.className = "pm-connector"; graph.append(line); }
    });
    const line = document.createElement("div"); line.className = "pm-connector"; graph.append(line);
    graph.append(createNode("PM 反思与终审", "审查证据 · 选址 · 反例 · 统稿", "pm", "pending"));
  };
  const findNode = (label: string) => Array.from(graph.querySelectorAll<HTMLElement>("[data-pm-node]")).find((node) => node.dataset.pmNode === label);
  const markNode = (label: string, state: string) => {
    const node = findNode(label);
    if (node) { node.classList.remove("active", "done", "pending"); node.classList.add(state); node.querySelector<HTMLElement>(".pm-node-state")!.textContent = state === "done" ? "✓" : state === "active" ? "…" : ""; }
  };
  panel.addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    const size = target.closest<HTMLElement>("[data-pm-size]")?.dataset.pmSize;
    if (size) {
      panel.style.width = size === "compact" ? "360px" : size === "wide" ? "68vw" : "440px";
      panel.classList.remove("collapsed");
      return;
    }
    const zoom = target.closest<HTMLElement>("[data-pm-zoom]")?.dataset.pmZoom;
    if (zoom) {
      graphScale = zoom === "in" ? Math.min(1.5, graphScale + .1) : zoom === "out" ? Math.max(.75, graphScale - .1) : 1;
      applyGraphScale();
      return;
    }
    const action = target.closest<HTMLElement>("[data-pm]")?.dataset.pm;
    if (action === "collapse") { panel.classList.toggle("collapsed"); return; }
    if (action === "replay") { replays.hidden = !replays.hidden; return; }
    if (action === "detail-close") { detail.hidden = true; return; }
    const file = target.closest<HTMLElement>("[data-pm-file]")?.dataset.pmFile;
    if (file) { replays.hidden = true; options.onReplay(file); }
  });
  graph.addEventListener("wheel", (event) => {
    event.preventDefault();
    graphScale = Math.max(.75, Math.min(1.5, graphScale + (event.deltaY < 0 ? .06 : -.06)));
    applyGraphScale();
  }, { passive: false });
  const resizeHandle = panel.querySelector<HTMLElement>(".pm-resize-handle")!;
  let resizeStart = 0;
  let widthStart = 0;
  resizeHandle.addEventListener("pointerdown", (event) => {
    resizeStart = event.clientX;
    widthStart = panel.getBoundingClientRect().width;
    resizeHandle.setPointerCapture(event.pointerId);
  });
  resizeHandle.addEventListener("pointermove", (event) => {
    if (!resizeHandle.hasPointerCapture(event.pointerId)) return;
    panel.style.width = `${Math.max(300, Math.min(window.innerWidth * .68, widthStart + event.clientX - resizeStart))}px`;
  });
  resizeHandle.addEventListener("pointerup", (event) => resizeHandle.releasePointerCapture(event.pointerId));
  const reset = () => {
    diagnosis = undefined;
    lastQuestion = "";
    directions.hidden = true;
    detail.hidden = true;
    setStatus("等待问题");
    round.textContent = "";
    question.textContent = "输入问题后，PM 会先判断意图和研究深度";
    graph.innerHTML = `<div class="pm-node pm-node-pm active"><i>✦</i><div><b>设计 PM</b><small>问题理解 · 方法决策</small></div></div><div class="pm-connector"></div><div class="pm-node pm-node-muted"><i>↳</i><div><b>等待动态任务编排</b><small>研究 · 设计 · 评估</small></div></div>`;
  };
  const setBusy = (value: boolean) => { busy = value; panel.classList.toggle("busy", value); if (value) setStatus("正在调用模型", "active"); };
  const setDiagnosis = (value: PMDiagnosis) => {
    diagnosis = value;
    lastQuestion = value.question;
    question.textContent = value.question;
    setStatus(value.fallbackUsed ? "诊断使用离线回退" : "诊断完成，等待方向", value.fallbackUsed ? "warn" : "done");
    renderDirections(value);
    showDetail("问题理解", `<p>${escapeHTML(value.userIntent)}</p><p>${escapeHTML(value.coreTensionAndAssumptions)}</p><p class="pm-clarify">${escapeHTML(value.clarifyQuestion)}</p>${value.methodDecision ? `<p><b>方法组合</b>　${escapeHTML(value.methodDecision.methods.join(" · "))}<br><span>${escapeHTML(value.methodDecision.depth)}</span></p>` : ""}`);
  };
  const event = (value: PMEvent) => {
    if (value.type === "diagnosis") { setDiagnosis(value.diagnosis); return; }
    if (value.type === "plan") { showPlan(value.plan.tasks); setStatus("任务已编排", "done"); round.textContent = value.round ? `第 ${value.round} 轮` : ""; return; }
    if (value.type === "tool_called") { setStatus(`检索中 · ${value.tool}`, "active"); showDetail(`${value.tool} 工具`, `<p>${escapeHTML((value.queries || []).join("\n"))}</p>`); return; }
    if (value.type === "tool_result") { setStatus(`证据已回传 · ${value.count ?? 0} 条`, "done"); return; }
    if (value.type === "task_start") { markNode(value.task.role, "active"); setStatus(`岗位执行中 · ${value.task.role}`, "active"); showDetail(value.task.role, `<p>${escapeHTML(value.task.job)}</p><p>依赖岗位：${escapeHTML(value.task.dependsOn.join("、") || "无")}</p>`); return; }
    if (value.type === "task_done") { markNode(value.result.task.role, "done"); if (value.result.spatialLayout) options.onLayout?.(value.result.spatialLayout); value.result.spatialLayouts?.forEach((layout) => options.onLayout?.(layout)); showDetail(`${value.result.task.role} · 已完成`, `<p>${escapeHTML(value.result.draft)}</p>`); return; }
    if (value.type === "pm_reflect") { markNode("PM 反思与终审", value.reflection.decision === "complete_task" ? "done" : "active"); setStatus(`PM 反思 · ${value.reflection.decision}`, "active"); showDetail("PM 反思审查", `<p>${escapeHTML(value.reflection.reason)}</p><p>补充检索：${escapeHTML((value.reflection.followUpQueries || []).join("、") || "无")}</p>`); return; }
    if (value.type === "return_dispatch") { setStatus("返回调度 · 深化研究", "active"); return; }
    if (value.type === "complete") { markNode("PM 反思与终审", "done"); setStatus("研究完成", "done"); options.onReport(value.report); return; }
    if (value.type === "error") { setStatus(value.message || "研究失败", "warn"); }
  };
  const report = (value: PMReport) => { markNode("PM 反思与终审", "done"); setStatus("研究完成", "done"); options.onReport(value); };
  const replay = (value: PMReport) => { report(value); };
  const error = (message: string) => { setStatus(message, "warn"); showDetail("研究请求失败", `<p>${escapeHTML(message)}</p><p>可以点击“回放”查看已生成的真实研究轨迹。</p>`); };
  return { panel, reset, setBusy, diagnosis: setDiagnosis, event, report, error, replay, getDiagnosis: () => diagnosis, getQuestion: () => lastQuestion, isBusy: () => busy };
}
