export type PMDirection = {
  id: string;
  label: string;
  rationale: string;
  reframedGoal: string;
};

export type PMDiagnosis = {
  question: string;
  mountains: string[];
  role: string;
  userIntent: string;
  coreTensionAndAssumptions: string;
  needsClarification: boolean;
  clarifyQuestion: string;
  directions: PMDirection[];
  methodDecision?: { methods: string[]; whySelected: string; researchPath: string; depth: string; stopCriteria: string };
  modelUsed?: string;
  fallbackUsed?: boolean;
};

export type PMTask = {
  id: string;
  role: string;
  group: "研究" | "设计" | "评估" | string;
  job: string;
  dependsOn: string[];
  tools: string[];
  searchQueries: string[];
};

export type PMPlan = { tasks: PMTask[]; goal?: string; strategy?: string; methods?: string[]; stopCriteria?: string[]; modelGenerated?: boolean };
export type PMLayoutNode = { code?: string; name: string; kind?: string; coordinates?: [number, number]; tileAt: [number, number]; program?: string; basis?: string };
export type PMSpatialLayout = { mountain: string; nodes: PMLayoutNode[]; path?: number[] };
export type PMCredibility = "官方/法规/实测" | "历史方志/文献" | "非官方/公众号与民间分享" | "地方传说";
export type PMEvidence = { id: string; title?: string; excerpt?: string; url?: string; sourceType?: string; credibility?: PMCredibility };
export type PMResult = { task: PMTask; draft: string; evidence?: PMEvidence[]; spatialLayout?: PMSpatialLayout; spatialLayouts?: PMSpatialLayout[]; risks?: string[] };
export type PMReflection = { decision: string; reason: string; missingEvidence?: string[]; followUpQueries?: string[]; reframe?: string; modelGenerated?: boolean };
export type PMReport = {
  title: string;
  executiveSummary: string;
  sections: { title: string; text: string; evidenceIds?: string[] }[];
  spatialLayout?: PMSpatialLayout[];
  pmReflectionSummary?: string;
  fieldChecks?: string[];
  evidence?: PMEvidence[];
  plan?: PMPlan;
  results?: PMResult[];
  modelGenerated?: boolean;
};
export type PMEvent =
  | { type: "run_start"; [key: string]: unknown }
  | { type: "stage"; message: string; taskId?: string; round?: number }
  | { type: "diagnosis"; diagnosis: PMDiagnosis }
  | { type: "plan"; plan: PMPlan; round?: number }
  | { type: "tool_called"; taskId: string; tool: string; queries?: string[] }
  | { type: "tool_result"; taskId: string; tool: string; count?: number; evidenceIds?: string[] }
  | { type: "task_start"; task: PMTask; round?: number }
  | { type: "task_done"; taskId: string; result: PMResult }
  | { type: "pm_reflect"; reflection: PMReflection; round?: number }
  | { type: "return_dispatch"; reflection: PMReflection; round?: number }
  | { type: "complete"; report: PMReport }
  | { type: "error"; message?: string; [key: string]: unknown };

/** Parse newline-delimited PM events while preserving an incomplete final line. */
export function parsePMNdjson(chunk: string, carry = "") {
  const lines = (carry + chunk).split(/\r?\n/);
  const remainder = lines.pop() || "";
  const events: PMEvent[] = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    try { events.push(JSON.parse(line) as PMEvent); } catch { /* malformed lines are ignored */ }
  }
  return { events, remainder };
}

export type PMRunSummary = { id: string; createdAt: string; question: string; places: string[]; eventCount: number; complete: boolean };
export type PMRunEnvelope = { id: string; createdAt: string; question: string; places: string[]; diagnosis?: PMDiagnosis; report?: PMReport; events?: PMEvent[] };

export type PMClientOptions = {
  graph: { reset: () => void; diagnosis: (value: PMDiagnosis) => void; event: (value: PMEvent) => void; report: (value: PMReport) => void; error: (value: string) => void; replay: (value: PMReport) => void };
  setBusy: (busy: boolean) => void;
};

const json = (value: unknown) => JSON.stringify(value);
async function post(payload: Record<string, unknown>, signal?: AbortSignal) {
  const response = await fetch("/api/design-pm", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: json(payload),
    signal,
  });
  if (!response.ok) throw new Error((await response.text().catch(() => "")) || `请求失败（${response.status}）`);
  return response;
}

export function mountPMClient(options: PMClientOptions) {
  let researchController: AbortController | undefined;
  let historyController: AbortController | undefined;
  const beginResearch = () => { researchController?.abort(); researchController = new AbortController(); return researchController.signal; };
  const beginHistory = () => { historyController?.abort(); historyController = new AbortController(); return historyController.signal; };
  const stop = () => { researchController?.abort(); historyController?.abort(); };
  const diagnose = async (question: string, places: string[], role: string) => {
    const signal = beginResearch();
    const response = await post({ action: "pm-diagnose", question, places, role }, signal);
    const value = (await response.json()) as { diagnosis?: PMDiagnosis };
    if (!value.diagnosis) throw new Error("诊断响应缺少 diagnosis");
    return value.diagnosis;
  };
  const execute = async (question: string, places: string[], role: string, diagnosis: PMDiagnosis, directionId: string) => {
    const signal = beginResearch();
    const response = await post({ action: "pm-execute", question, places, role, diagnosis, directionId }, signal);
    if (!response.body) throw new Error("研究响应没有流");
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const item = await reader.read();
      buffer += decoder.decode(item.value || new Uint8Array(), { stream: !item.done });
      const parsed = parsePMNdjson(buffer);
      buffer = parsed.remainder;
      parsed.events.forEach((event) => options.graph.event(event));
      if (item.done) break;
    }
    if (buffer.trim()) {
      try { options.graph.event(JSON.parse(buffer) as PMEvent); } catch { /* ignore a partial tail */ }
    }
  };
  const run = async (question: string, places: string[], role: string) => {
    options.setBusy(true);
    options.graph.reset();
    try {
      const diagnosis = await diagnose(question, places, role);
      options.graph.diagnosis(diagnosis);
      if (!diagnosis.directions.length) throw new Error("诊断没有给出研究方向");
      // Clarifying questions are a real gate. The user must choose a direction
      // or submit a custom answer before execution starts.
      if (!diagnosis.needsClarification) {
        await execute(question, places, role, diagnosis, diagnosis.directions[0].id);
      }
    } catch (error) {
      if ((error as Error)?.name !== "AbortError") options.graph.error(error instanceof Error ? error.message : "研究请求失败");
    } finally {
      options.setBusy(false);
    }
  };
  const runDirection = async (question: string, places: string[], role: string, diagnosis: PMDiagnosis, directionId: string, customAnswer = "") => {
    options.setBusy(true);
    const enrichedQuestion = customAnswer ? `${question}\n用户对主动追问的补充：${customAnswer}` : question;
    try { await execute(enrichedQuestion, places, role, diagnosis, directionId); }
    catch (error) { if ((error as Error)?.name !== "AbortError") options.graph.error(error instanceof Error ? error.message : "研究请求失败"); }
    finally { options.setBusy(false); }
  };
  const listRuns = async (limit = 50) => {
    const signal = beginHistory();
    const response = await post({ action: "pm-runs", limit }, signal);
    const value = (await response.json()) as { runs?: PMRunSummary[] };
    return Array.isArray(value.runs) ? value.runs : [];
  };
  const loadRun = async (id: string) => {
    options.setBusy(true);
    try {
      const signal = beginHistory();
      const response = await post({ action: "pm-run", id }, signal);
      const value = (await response.json()) as PMRunEnvelope;
      options.graph.reset();
      if (value.diagnosis) options.graph.diagnosis(value.diagnosis);
      if (Array.isArray(value.events)) value.events.forEach((event) => options.graph.event(event));
      if (value.report) options.graph.replay(value.report);
      return value;
    } catch (error) {
      if ((error as Error)?.name !== "AbortError") options.graph.error(error instanceof Error ? error.message : "历史记录读取失败");
      return undefined;
    } finally { options.setBusy(false); }
  };
  const replay = async (file: string) => {
    options.setBusy(true);
    try {
      const signal = beginHistory();
      const response = await fetch(`/research/${encodeURIComponent(file)}.json`, { cache: "no-store", signal });
      if (!response.ok) throw new Error(`找不到研究轨迹 ${file}`);
      const value = (await response.json()) as { diagnosis?: PMDiagnosis; report?: PMReport; events?: PMEvent[] };
      options.graph.reset();
      if (value.diagnosis) options.graph.diagnosis(value.diagnosis);
      if (value.events?.length) value.events.forEach((event) => options.graph.event(event));
      if (value.report) options.graph.replay(value.report);
    } catch (error) { options.graph.error(error instanceof Error ? error.message : "轨迹读取失败"); }
    finally { options.setBusy(false); }
  };
  return { run, runDirection, replay, listRuns, loadRun, stop };
}
