import type { PMDiagnosis, PMEvent, PMReport, PMRunSummary, PMSpatialLayout, PMTask } from "./pm-client";

const humanize = (value: unknown) => String(value ?? "").replaceAll("complete_task", "完成任务").replaceAll("continue_research", "继续研究").replaceAll("reframe_problem", "重构问题");
const escapeHTML = (value: unknown) => humanize(value).replace(/[&<>\"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char] || char);
const icon = (kind: string) => kind === "设计" ? "◇" : kind === "评估" ? "△" : "○";

export type PMGraphOptions = {
  onDirection: (directionId: string, customAnswer?: string) => void;
  onReport: (report: PMReport) => void;
  onLayout?: (layout: PMSpatialLayout) => void;
  onReplay: (file: string) => void;
  onHistory: () => void;
  onRun: (id: string) => void;
  onClose?: () => void;
  onError?: () => void;
};

/** Native PM shell. The graph is a compact DAG with an SVG edge layer and HTML cards. */
export function mountPMGraph(options: PMGraphOptions) {
  const panel = document.createElement("section");
  panel.id = "pm-graph-panel";
  panel.setAttribute("aria-label", "设计 PM 研究图谱");
  panel.innerHTML = `
    <div class="pm-panel-head"><div><span class="pm-kicker">DESIGN PM</span><h2>设计 PM</h2></div><div class="pm-head-actions"><button type="button" data-pm="replay" title="加载真实研究轨迹">历史 / 回放</button><button type="button" data-pm="close" title="关闭研究面板">关闭</button></div></div>
    <div class="pm-panel-body">
      <div class="pm-live"><span class="pm-pulse"></span><b data-pm-status>等待问题</b><small data-pm-round></small><time data-pm-elapsed>00.0s</time></div><div class="pm-progress"><i data-pm-progress></i></div>
      <div class="pm-question" data-pm-question>输入问题后，PM 会先判断意图和研究深度</div>
      <section class="pm-graph-frame"><div class="pm-graph-title"><span>研究图谱</span><button type="button" data-pm="fullscreen">⛶ 放大全屏</button></div><div class="pm-graph" data-pm-graph><div class="pm-dag"><svg class="pm-dag-lines" aria-hidden="true"></svg><div class="pm-dag-nodes"></div></div></div></section>
      <div class="pm-direction-wrap" data-pm-directions hidden><div class="pm-section-label">主动追问</div><div class="pm-clarify" data-pm-clarify></div><div class="pm-direction-actions"><button type="button" class="pm-confirm" data-pm="confirm-direction">✓ 是，按这个切口开始</button><button type="button" class="pm-secondary" data-pm="alternate-directions">换个方向 / 我补充一句</button></div><div class="pm-alt-directions" data-pm-alt hidden><div class="pm-direction-list" data-pm-direction-list></div><form class="pm-custom-direction" data-pm-custom><textarea name="answer" rows="1" maxlength="120" placeholder="补充一句你的重点…"></textarea><button type="submit">发送</button></form></div></div><div class="pm-locked" data-pm-locked hidden>✓ 已锁定切口：<b data-pm-locked-text></b></div>
      <div class="pm-detail" data-pm-detail hidden></div>
      <div class="pm-report-host" data-pm-report hidden><div class="pm-report-head" data-pm-report-head></div><div class="pm-report-scroll" data-pm-report-scroll></div><div class="pm-report-bottom" data-pm-report-bottom></div></div>
      <div class="pm-replay-menu" data-pm-replays hidden><button type="button" data-pm-file="yuelu-hnu-fusion">岳麓山 × 湖南大学</button><button type="button" data-pm-file="concert-siting-11hills">十一山演唱会选址</button></div>
    </div>`;
  document.querySelector("main")?.append(panel);
  const status = panel.querySelector<HTMLElement>("[data-pm-status]")!;
  const round = panel.querySelector<HTMLElement>("[data-pm-round]")!;
  const elapsed = panel.querySelector<HTMLElement>("[data-pm-elapsed]")!;
  const progress = panel.querySelector<HTMLElement>("[data-pm-progress]")!;
  const question = panel.querySelector<HTMLElement>("[data-pm-question]")!;
  const graph = panel.querySelector<HTMLElement>("[data-pm-graph]")!;
  const nodesLayer = panel.querySelector<HTMLElement>(".pm-dag-nodes")!;
  const linesLayer = panel.querySelector<SVGSVGElement>(".pm-dag-lines")!;
  const directions = panel.querySelector<HTMLElement>("[data-pm-directions]")!;
  const directionList = panel.querySelector<HTMLElement>("[data-pm-direction-list]")!;
  const clarify = panel.querySelector<HTMLElement>("[data-pm-clarify]")!;
  const alternate = panel.querySelector<HTMLElement>("[data-pm-alt]")!;
  const locked = panel.querySelector<HTMLElement>("[data-pm-locked]")!;
  const lockedText = panel.querySelector<HTMLElement>("[data-pm-locked-text]")!;
  const customForm = panel.querySelector<HTMLFormElement>("[data-pm-custom]")!;
  const detail = panel.querySelector<HTMLElement>("[data-pm-detail]")!;
  const reportHost = panel.querySelector<HTMLElement>("[data-pm-report]")!;
  const replays = panel.querySelector<HTMLElement>("[data-pm-replays]")!;
  let diagnosis: PMDiagnosis | undefined;
  let lastQuestion = "";
  let busy = false;
  let tasks: PMTask[] = [];
  let planRounds: { round: number; tasks: PMTask[] }[] = [];
  let graphTasks: (PMTask & { domId: string; round: number })[] = [];
  let selectedDirection = "";
  let directionLocked = false;
  let timer: number | undefined;
  let startedAt = 0;
  const stopTimer = () => { if (timer !== undefined) window.clearInterval(timer); timer = undefined; };
  const startTimer = () => {
    stopTimer(); startedAt = performance.now();
    const tick = () => { const seconds = (performance.now() - startedAt) / 1000; elapsed.textContent = `${seconds.toFixed(1).padStart(4, "0")}s`; progress.style.setProperty("--pm-progress", `${Math.min(100, seconds * 7)}%`); };
    tick(); timer = window.setInterval(tick, 100);
  };
  const lockDirection = (label: string) => {
    directionLocked = true;
    directions.hidden = true;
    alternate.hidden = true;
    locked.hidden = false;
    lockedText.textContent = label.length > 24 ? `${label.slice(0, 24)}…` : label;
    startTimer();
    setStatus("设计 PM 正在选定方法与编排团队…", "active");
    graph.classList.add("pm-running-focus");
  };
  const taskDetails = new Map<string, string>();
  const setStatus = (value: string, tone = "") => { status.textContent = value; status.dataset.tone = tone; };
  const createNode = (label: string, sub: string, group: string, state = "", id = "") => {
    const node = document.createElement("article");
    node.className = `pm-node pm-dag-node pm-node-${group} ${state}`;
    node.dataset.pmNode = label;
    if (id) node.dataset.pmTaskId = id;
    node.innerHTML = `<i>${icon(group)}</i><div><b>${escapeHTML(label)}</b><small>${escapeHTML(sub)}</small></div><span class="pm-node-state"></span>`;
    const detailKey = id.replace(/^r\d+-/, "");
    node.onclick = () => showDetail(label, taskDetails.get(detailKey) || `<p>${escapeHTML(sub)}</p>`);
    return node;
  };
  const showDetail = (title: string, body: string) => { detail.hidden = false; detail.innerHTML = `<div class="pm-detail-head"><b>${escapeHTML(title)}</b><button type="button" data-pm="detail-close">收起</button></div><div class="pm-detail-text">${body}</div>`; };
  const point = (node: Element, box: DOMRect) => { const r = node.getBoundingClientRect(); return { x: r.left - box.left + r.width / 2, y: r.top - box.top + r.height / 2 }; };
  const drawEdges = () => {
    const dag = graph.querySelector<HTMLElement>(".pm-dag");
    if (!dag) return;
    const box = dag.getBoundingClientRect();
    linesLayer.setAttribute("viewBox", `0 0 ${Math.max(1, box.width)} ${Math.max(1, box.height)}`);
    linesLayer.innerHTML = "";
    const root = dag.querySelector<HTMLElement>('[data-pm-task-id="pm-root"]');
    const reflection = dag.querySelector<HTMLElement>('[data-pm-task-id="pm-reflect"]');
    const final = dag.querySelector<HTMLElement>('[data-pm-task-id="pm-final"]');
    const byId = new Map<string, HTMLElement>(Array.from(dag.querySelectorAll<HTMLElement>("[data-pm-task-id]")).map((n) => [n.dataset.pmTaskId!, n]));
    const path = (from: Element | null, to: Element | null, cls = "") => {
      if (!from || !to) return;
      const a = point(from, box), b = point(to, box), mid = (a.y + b.y) / 2;
      const el = document.createElementNS("http://www.w3.org/2000/svg", "path");
      el.setAttribute("d", `M ${a.x} ${a.y} C ${a.x} ${mid}, ${b.x} ${mid}, ${b.x} ${b.y}`);
      el.setAttribute("class", `pm-dag-edge ${cls}`); linesLayer.append(el);
    };
    for (const task of graphTasks) {
      const node = byId.get(task.domId);
      if (!node) continue;
      if (!task.dependsOn.length) path(root, node);
      for (const dep of task.dependsOn) {
        const upstream = [...graphTasks].reverse().find((candidate) => candidate.id === dep && candidate.round <= task.round);
        path(byId.get(upstream?.domId || dep) || root, node);
      }
    }
    path(reflection, final);
    if (reflection && graphTasks.length) graphTasks.forEach((task) => path(byId.get(task.domId) || null, reflection));
    if (graph.classList.contains("pm-return-loop") && root && reflection) {
      const a = point(reflection, box), b = point(root, box);
      const loop = document.createElementNS("http://www.w3.org/2000/svg", "path");
      loop.setAttribute("d", `M ${a.x} ${a.y} C ${a.x - 90} ${a.y + 42}, ${b.x - 90} ${b.y - 42}, ${b.x} ${b.y}`);
      loop.setAttribute("class", "pm-dag-edge pm-dag-loop");
      linesLayer.append(loop);
    }
  };
  const renderDAG = (nextTasks: PMTask[] = tasks, roundNumber = 1, append = false) => {
    if (!append) planRounds = [];
    planRounds.push({ round: roundNumber, tasks: nextTasks });
    tasks = planRounds.flatMap((entry) => entry.tasks);
    graphTasks = planRounds.flatMap((entry) => entry.tasks.map((task) => ({ ...task, domId: `r${entry.round}-${task.id}`, round: entry.round })));
    nodesLayer.replaceChildren();
    const root = createNode("① 问题与切口确认", "PM 诊断 · 方向确认", "pm", "active", "pm-root");
    nodesLayer.append(root);
    const phase = document.createElement("div"); phase.className = "pm-dag-phase"; phase.innerHTML = `<span>② PM 方法决策</span><span>③ 多源取证 · 方志 / GIS / 联网</span>`; nodesLayer.append(phase);
    const groups = ["研究", "设计", "评估"];
    const columns = new Map<string, HTMLElement>();
    groups.forEach((group) => { const column = document.createElement("div"); column.className = "pm-dag-column"; column.dataset.group = group; columns.set(group, column); nodesLayer.append(column); });
    graphTasks.forEach((task) => columns.get(task.group)?.append(createNode(`第${task.round}轮 · ${task.role}`, `${task.group} · ${task.tools.join(" / ") || "知识库"}`, task.group, "pending", task.domId)));
    const reflection = createNode("⑤ PM 反思审查", "证据冲突 · 红线 · 反例", "pm", "pending", "pm-reflect");
    const final = createNode("⑦ 最终成果交付", "设计 PM 统稿 · 现场核验", "pm", "pending", "pm-final");
    nodesLayer.append(reflection, final);
    requestAnimationFrame(drawEdges);
  };
  new ResizeObserver(() => drawEdges()).observe(graph);
  const renderDirections = (value: PMDiagnosis) => {
    // pm-execute echoes the diagnosis as its first stream event. Preserve the
    // already locked state instead of reopening the clarification controls.
    if (directionLocked || graph.classList.contains("pm-running-focus") || !reportHost.hidden) {
      directions.hidden = true;
      alternate.hidden = true;
      locked.hidden = false;
      return;
    }
    directions.hidden = !value.needsClarification;
    alternate.hidden = true;
    locked.hidden = true;
    const compact = Array.from(String(value.clarifyQuestion || "")).slice(0, 65).join("");
    clarify.innerHTML = `<b>PM 点破</b><p>${escapeHTML(compact)}</p>`;
    const first = value.directions[0];
    selectedDirection = first?.id || "";
    const start = () => { if (!first) return; lockDirection(first.label); options.onDirection(first.id); };
    panel.querySelector<HTMLButtonElement>('[data-pm="confirm-direction"]')!.onclick = start;
    directionList.innerHTML = value.directions.slice(1, 3).map((item) => `<button type="button" class="pm-direction" data-pm-direction="${escapeHTML(item.id)}">${escapeHTML(Array.from(item.label).slice(0, 14).join(""))}</button>`).join("");
    directionList.querySelectorAll<HTMLButtonElement>("[data-pm-direction]").forEach((button) => button.onclick = () => {
      selectedDirection = button.dataset.pmDirection || "";
      const item = value.directions.find((entry) => entry.id === selectedDirection);
      lockDirection(item?.label || button.textContent || "已选切口");
      options.onDirection(selectedDirection);
    });
  };
  const findNode = (label: string) => Array.from(graph.querySelectorAll<HTMLElement>("[data-pm-node]"))
    .find((node) => node.dataset.pmNode === label || node.dataset.pmNode?.includes(label));
  const markNode = (label: string, state: string) => { const node = findNode(label); if (node) { node.classList.remove("active", "done", "pending"); node.classList.add(state); const mark = node.querySelector<HTMLElement>(".pm-node-state"); if (mark) mark.textContent = state === "done" ? "✓" : state === "active" ? "…" : ""; } };
  const markTaskNode = (taskId: string, state: string) => {
    const node = Array.from(graph.querySelectorAll<HTMLElement>("[data-pm-task-id]")).reverse().find((item) => item.dataset.pmTaskId?.endsWith(`-${taskId}`));
    if (!node) return;
    node.classList.remove("active", "done", "pending"); node.classList.add(state);
    const mark = node.querySelector<HTMLElement>(".pm-node-state"); if (mark) mark.textContent = state === "done" ? "✓" : state === "active" ? "…" : "";
  };
  panel.addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    const action = target.closest<HTMLElement>("[data-pm]")?.dataset.pm;
    if (action === "fullscreen") { panel.classList.toggle("pm-fullscreen"); const button = target.closest<HTMLButtonElement>("button"); if (button) { const expanded = panel.classList.contains("pm-fullscreen"); button.textContent = expanded ? "缩小还原" : "⛶ 放大全屏"; button.setAttribute("aria-label", expanded ? "缩小还原" : "⛶ 放大全屏"); } return; }
    if (action === "close") { options.onClose?.(); return; }
    if (action === "alternate-directions") { alternate.hidden = !alternate.hidden; return; }
    if (action === "replay") { const opening = replays.hidden; replays.hidden = !replays.hidden; if (opening) options.onHistory(); return; }
    if (action === "detail-close") { detail.hidden = true; return; }
    const file = target.closest<HTMLElement>("[data-pm-file]")?.dataset.pmFile;
    if (file) { replays.hidden = true; options.onReplay(file); }
    const run = target.closest<HTMLElement>("[data-pm-run]")?.dataset.pmRun;
    if (run) { replays.hidden = true; options.onRun(run); }
  });
  customForm.onsubmit = (event) => { event.preventDefault(); const answer = String(new FormData(customForm).get("answer") || "").trim(); if (answer) { lockDirection(answer); options.onDirection(selectedDirection || diagnosis?.directions[0]?.id || "custom", answer); } };
  const reset = () => { stopTimer(); directionLocked = false; diagnosis = undefined; lastQuestion = ""; tasks = []; planRounds = []; graphTasks = []; selectedDirection = ""; taskDetails.clear(); directions.hidden = true; alternate.hidden = true; locked.hidden = true; detail.hidden = true; reportHost.hidden = true; graph.classList.remove("pm-running-focus", "pm-return-loop"); elapsed.textContent = "00.0s"; progress.style.setProperty("--pm-progress", "0%"); setStatus("等待问题"); round.textContent = ""; question.textContent = "输入问题后，PM 会先判断意图和研究深度"; renderDAG([]); };
  const setBusy = (value: boolean) => { busy = value; panel.classList.toggle("busy", value); if (value) setStatus("正在调用模型", "active"); };
  const setDiagnosis = (value: PMDiagnosis) => { diagnosis = value; lastQuestion = value.question; question.textContent = value.question; setStatus(value.fallbackUsed ? "诊断使用离线回退" : "诊断完成 · 等待确认方向", value.fallbackUsed ? "warn" : "done"); renderDirections(value); showDetail("问题理解", `<p>${escapeHTML(value.userIntent)}</p><p>${escapeHTML(value.coreTensionAndAssumptions)}</p>`); };
  const event = (value: PMEvent) => {
    if (value.type === "diagnosis") { setDiagnosis(value.diagnosis); return; }
    if (value.type === "stage") { setStatus(value.message, "active"); if (value.round) round.textContent = `第 ${value.round} 轮`; return; }
    if (value.type === "plan") { renderDAG(value.plan.tasks, value.round || planRounds.length + 1, planRounds.length > 0); setStatus("设计 PM 正在匹配方法并编排团队…", "active"); round.textContent = value.round ? `第 ${value.round} 轮` : ""; return; }
    if (value.type === "tool_called") { setStatus(`检索中 · ${value.tool}`, "active"); showDetail(`${value.tool} 工具`, `<p>${escapeHTML((value.queries || []).join("\n"))}</p>`); return; }
    if (value.type === "tool_result") { setStatus(`证据已回传 · ${value.count ?? 0} 条`, "done"); return; }
    if (value.type === "task_start") { taskDetails.set(value.task.id, `<p>${escapeHTML(value.task.job)}</p><p>依赖岗位：${escapeHTML(value.task.dependsOn.join("、") || "无")}</p><p>搜索词：${escapeHTML(value.task.searchQueries.join(" · ") || "无")}</p>`); markTaskNode(value.task.id, "active"); setStatus(`岗位执行中 · ${value.task.role}`, "active"); showDetail(value.task.role, taskDetails.get(value.task.id)!); return; }
    if (value.type === "task_done") { taskDetails.set(value.result.task.id, `<p>${escapeHTML(value.result.draft)}</p><p class="pm-tool-evidence">证据：${escapeHTML((value.result.evidence || []).map((item) => `[${item.id}] ${item.title || ""}`).join(" · ") || "暂无证据片段")}</p>`); markTaskNode(value.result.task.id, "done"); if (value.result.spatialLayout) options.onLayout?.(value.result.spatialLayout); value.result.spatialLayouts?.forEach((layout) => options.onLayout?.(layout)); showDetail(`${value.result.task.role} · 已完成`, `<p>${escapeHTML(value.result.draft)}</p>`); return; }
    if (value.type === "pm_reflect") { markNode("PM 反思审查", value.reflection.decision === "complete_task" ? "done" : "active"); setStatus(value.reflection.decision === "complete_task" ? "研究完成" : "需要深化研究", "active"); showDetail("PM 反思审查", `<p>${escapeHTML(value.reflection.reason)}</p><p>补充检索：${escapeHTML((value.reflection.followUpQueries || []).join("、") || "无")}</p>`); return; }
    if (value.type === "return_dispatch") { setStatus("↻ 返回调度 · 深化研究", "active"); graph.classList.add("pm-return-loop"); requestAnimationFrame(drawEdges); return; }
    if (value.type === "complete") { directions.hidden = true; alternate.hidden = true; locked.hidden = !directionLocked; markNode("PM 反思审查", "done"); markNode("最终成果", "done"); reportHost.hidden = false; setStatus("研究完成", "done"); stopTimer(); options.onReport(value.report); return; }
    if (value.type === "error") { stopTimer(); options.onError?.(); setStatus(value.message || "研究失败", "warn"); }
  };
  const report = (value: PMReport) => { directions.hidden = true; alternate.hidden = true; locked.hidden = !directionLocked; markNode("PM 反思审查", "done"); markNode("最终成果", "done"); reportHost.hidden = false; setStatus("研究完成", "done"); stopTimer(); options.onReport(value); };
  const replay = (value: PMReport) => report(value);
  const setHistory = (items: PMRunSummary[]) => {
    const curated = `<div class="pm-history-label">精选回放</div><button type="button" data-pm-file="yuelu-hnu-fusion">岳麓山 × 湖南大学</button><button type="button" data-pm-file="concert-siting-11hills">十一山演唱会选址</button>`;
    const history = items.length
      ? `<div class="pm-history-label">本机历史 · ${items.length}</div>` + items.map((item) => `<button type="button" data-pm-run="${escapeHTML(item.id)}"><b>${escapeHTML(item.question || "未命名研究")}</b><small>${escapeHTML((item.places || []).join("、") || "湘江全域")} · ${escapeHTML(new Date(item.createdAt).toLocaleString("zh-CN", { dateStyle: "short", timeStyle: "short" }))}${item.complete ? " · 已完成" : " · 进行中"}</small></button>`).join("")
      : `<div class="pm-history-label">本机历史</div><small class="pm-history-empty">暂无保存记录</small>`;
    replays.innerHTML = history + curated;
    replays.hidden = false;
  };
  const error = (message: string) => { options.onError?.(); setStatus(message, "warn"); showDetail("研究请求失败", `<p>${escapeHTML(message)}</p>`); };
  const reportElements = () => ({ sidehead: panel.querySelector<HTMLElement>("[data-pm-report-head]")!, scroll: panel.querySelector<HTMLElement>("[data-pm-report-scroll]")!, bottom: panel.querySelector<HTMLElement>("[data-pm-report-bottom]")! });
  return { panel, reset, setBusy, diagnosis: setDiagnosis, event, report, error, replay, setHistory, reportElements, getDiagnosis: () => diagnosis, getQuestion: () => lastQuestion, isBusy: () => busy };
}
