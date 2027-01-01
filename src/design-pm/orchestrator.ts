import { complete } from "../agent-studio/model-service";
import type { Personal } from "../agent-studio/personal";
import { project } from "../experience/geo";
import { queryKnowledgeHub, type HubEvidence } from "./knowledge-hub";
import {
  queryMountainSpatialProfile,
  suggestAnchorPoints,
  type AnchorPoint,
  type MountainSpatialProfile,
} from "./spatial-tool";
import tiles from "../../user-atlas/geo.json";

export type AgentGroup = "研究" | "设计" | "评估";
export type ToolId = "team_kb" | "classics" | "spatial_gis" | "web_search";
export type ReflectionDecision = "continue_research" | "reframe_problem" | "complete_task";

export type PMTask = {
  id: string;
  role: string;
  group: AgentGroup;
  job: string;
  output: string;
  dependsOn: string[];
  tools: ToolId[];
  searchQueries: string[];
};

export type PMPlan = {
  question: string;
  goal: string;
  strategy: string;
  methods: string[];
  stopCriteria: string[];
  tasks: PMTask[];
};

export type PMEvidence = HubEvidence & { id: string; taskId: string; tool: ToolId };
export type LayoutNode = {
  code: string;
  name: string;
  kind: string;
  coordinates: [number, number];
  tileAt: [number, number];
  program: string;
  basis: string;
};
export type SpatialLayout = { mountain: string; nodes: LayoutNode[]; path: number[] };
export type PMTaskResult = {
  task: PMTask;
  draft: string;
  evidence: PMEvidence[];
  spatialLayout?: SpatialLayout;
  spatialLayouts?: SpatialLayout[];
  risks?: string[];
};
export type Reflection = {
  decision: ReflectionDecision;
  reason: string;
  missingEvidence: string[];
  followUpQueries: string[];
  reframe?: string;
};

export type PMEvent =
  | { type: "plan"; plan: PMPlan; round: number }
  | { type: "tool_called"; taskId: string; tool: ToolId; queries: string[] }
  | { type: "tool_result"; taskId: string; tool: ToolId; count: number; evidenceIds: string[] }
  | { type: "task_start"; task: PMTask; round: number }
  | { type: "task_done"; taskId: string; result: PMTaskResult }
  | { type: "pm_reflect"; reflection: Reflection; round: number }
  | { type: "return_dispatch"; reflection: Reflection; round: number }
  | { type: "complete"; report: PMFinalReport };

export type PMFinalReport = {
  title: string;
  executiveSummary: string;
  sections: { title: string; text: string; evidenceIds: string[] }[];
  spatialLayout: SpatialLayout[];
  pmReflectionSummary: string;
  fieldChecks: string[];
  evidence: PMEvidence[];
  plan: PMPlan;
  results: PMTaskResult[];
};

export type OrchestrationInput = {
  question: string;
  mountains: string[];
  goal?: string;
  methods?: string[];
  personal?: Personal;
  signal?: AbortSignal;
  maxRounds?: number;
  forceReflection?: ReflectionDecision;
};

export type OrchestrationRun = { report: PMFinalReport; events: PMEvent[]; rounds: number };

type ProfileMap = Map<string, MountainSpatialProfile>;
const q = (value: string) => value.trim().slice(0, 240);
const unique = <T>(items: T[]) => [...new Set(items)];

function isComparison(question: string, mountains: string[]) {
  return mountains.length > 1 || /哪一座|哪个|比较|对比|适合/.test(question);
}
function isCulture(question: string) {
  return /文化|文脉|书院|历史|活化|古渡|摩崖|记忆|融合/.test(question);
}
function isEvent(question: string) {
  return /演唱会|音乐节|活动|演艺|集散|场地/.test(question);
}

/** Build a small DAG from the question rather than dispatching every available role. */
export function buildOrchestrationPlan(input: OrchestrationInput): PMPlan {
  const question = q(input.question);
  const goal = q(input.goal || question);
  const comparison = isComparison(question, input.mountains);
  const culture = isCulture(question);
  const event = isEvent(question);
  const methods = unique((input.methods || []).filter(Boolean)).slice(0, 3);
  if (!methods.length) {
    methods.push(culture ? "文脉考据" : "利益相关者地图", comparison ? "多准则决策分析" : "服务蓝图·服务设计", "反例检验");
  }
  const tasks: PMTask[] = [];
  const add = (task: Omit<PMTask, "id">) => {
    tasks.push({ ...task, id: `task-${tasks.length + 1}` });
  };
  const primaryQueries = culture
    ? ["岳麓书院 会讲 书院古渡 摩崖", "地方志 碑刻 文保 规划"]
    : event
      ? ["国内外山地景区 演唱会 场地 交通", "长沙 大王山 湘江欢乐城 音乐节"]
      : [question + " 近期规划", question + " 真实案例"];
  add({
    role: culture ? "历史文脉研究员" : "问题与证据研究员",
    group: "研究",
    job: culture ? "核对文脉线索与当代使用机制，区分史料与设计推断" : "建立问题的事实底表、证据等级与关键变量",
    output: "史料、团队资料与案例证据摘要",
    dependsOn: [],
    tools: ["classics", "team_kb", "web_search"],
    searchQueries: primaryQueries,
  });
  add({
    role: comparison ? "空间与交通 GIS 分析师" : "空间与慢行 GIS 分析师",
    group: "研究",
    job: "用真实 DEM、站点、入口和地标比较空间条件",
    output: "高程坡度、站点步行和真实锚点数据",
    dependsOn: [],
    tools: ["spatial_gis"],
    searchQueries: [],
  });
  if (comparison || event) {
    add({
      role: "联网案例与业态研究员",
      group: "研究",
      job: "按专业查询词检索可对照案例、运营动态和集散条件",
      output: "案例对照及适用条件",
      dependsOn: ["task-1"],
      tools: ["web_search", "team_kb"],
      searchQueries: event ? ["山地景区 演唱会 场地 交通 案例", "长沙 大王山 音乐节 交通"] : [question + " 国内外对标案例", question + " 近期动态"],
    });
  }
  add({
    role: culture ? "空间与公共机制设计师" : "空间与服务系统设计师",
    group: "设计",
    job: culture ? "把史料和真实空间转成可感知的节点、路径与日常机制" : "依据上游证据提出因地制宜的空间与服务方案",
    output: "真实空间锚点、节点功能和连接路径",
    dependsOn: tasks.filter((task) => task.group === "研究").map((task) => task.id),
    tools: ["spatial_gis", "classics", "team_kb"],
    searchQueries: [],
  });
  add({
    role: event ? "法规与生态红线审查员" : "反例与社会价值评估员",
    group: "评估",
    job: event ? "检查集散规模、保护红线、坡度、防洪与噪声冲击" : "用红线、利益冲突和反例压力测试方案",
    output: "风险清单、证据缺口与修正建议",
    dependsOn: tasks.filter((task) => task.group === "研究" || task.group === "设计").map((task) => task.id),
    tools: ["team_kb", "classics", "spatial_gis"],
    searchQueries: [],
  });
  return {
    question,
    goal,
    strategy: comparison ? "先建立同口径空间与运营指标，再比较梯队并用反例淘汰" : "先核对文脉与空间事实，再把真实锚点转成可验证的公共机制",
    methods,
    stopCriteria: ["每个核心判断至少有一条可追溯证据", "设计节点都能落到真实经纬度和瓦片坐标", "评估岗已检查红线、利益冲突和关键反例"],
    tasks: tasks.slice(0, 6),
  };
}

function profileIndex(profiles: MountainSpatialProfile[]): ProfileMap {
  return new Map(profiles.map((profile) => [profile.mountain, profile]));
}
function tileAt(profile: MountainSpatialProfile, coordinates: [number, number]): [number, number] {
  const [x, z] = project(coordinates);
  const tile = (tiles as Record<string, { x: number; z: number }>)[profile.key];
  return [Number((x / 10 - (tile?.x ?? 0)).toFixed(4)), Number((z / 10 - (tile?.z ?? 0)).toFixed(4))];
}
function evidenceForHub(task: PMTask, result: Awaited<ReturnType<typeof queryKnowledgeHub>>): PMEvidence[] {
  return result.evidence.map((item) => ({ ...item, id: item.id, taskId: task.id, tool: item.source === "web" ? "web_search" : item.source === "spatial" ? "spatial_gis" : item.source === "classics" ? "classics" : "team_kb" }));
}
function layoutFor(task: PMTask, profiles: MountainSpatialProfile[], anchors: AnchorPoint[]): SpatialLayout[] {
  if (task.group !== "设计") return [];
  const byMountain = profileIndex(profiles);
  const grouped = new Map<string, AnchorPoint[]>();
  for (const anchor of anchors) {
    const profile = profiles.find((candidate) => candidate.anchors.some((point) => point.id === anchor.id));
    if (!profile) continue;
    const list = grouped.get(profile.mountain) || [];
    if (!list.some((point) => point.id === anchor.id)) list.push(anchor);
    grouped.set(profile.mountain, list);
  }
  return [...grouped.entries()].flatMap(([mountain, points]) => {
    const profile = byMountain.get(mountain);
    if (!profile) return [];
    const nodes = points.slice(0, 5).map((point, index) => ({
      code: String(index + 1).padStart(2, "0"),
      name: point.name,
      kind: point.kind,
      coordinates: point.coordinates,
      tileAt: tileAt(profile, point.coordinates),
      program: index === 0 ? "入口信息与公共导览" : index === 1 ? "文脉/生态体验节点" : "社区共用活动节点",
      basis: `${point.source} · ${point.precision}`,
    }));
    return nodes.length >= 2 ? [{ mountain, nodes, path: nodes.map((_, index) => index) }] : [];
  });
}

async function callTool(task: PMTask, tool: ToolId, input: OrchestrationInput, profiles: MountainSpatialProfile[], signal: AbortSignal, emit: (event: PMEvent) => void, evidenceOffset: number) {
  emit({ type: "tool_called", taskId: task.id, tool, queries: task.searchQueries });
  let evidence: PMEvidence[] = [];
  let nextProfiles = profiles;
  let anchors: AnchorPoint[] = [];
  if (tool === "spatial_gis") {
    nextProfiles = queryMountainSpatialProfile(input.mountains);
    anchors = nextProfiles.flatMap((profile) => suggestAnchorPoints(profile.mountain, input.question));
    evidence = nextProfiles.map((profile, index) => ({
      id: `E${index + 1}`,
      taskId: task.id,
      tool,
      title: `${profile.mountain}真实空间剖面`,
      url: profile.sources[0] || "",
      excerpt: `中心坐标 [${profile.center.join(", ")}]，高程 ${profile.terrain.elevationMinMeters}–${profile.terrain.elevationMaxMeters}m，起伏 ${profile.terrain.reliefMeters}m，${profile.transitStops.length} 个站点，${profile.anchors.length} 个候选锚点。`,
      source: "spatial",
      sourceType: "真实空间数据",
      hill: profile.mountain,
      objects: [profile],
    }));
  } else {
    const hub = await queryKnowledgeHub({
      mountains: input.mountains,
      question: input.question,
      terms: task.searchQueries,
      dimensions: tool === "classics" ? ["历史", "文化", "文保"] : undefined,
      includeWeb: tool === "web_search",
      signal,
      limit: 40,
    });
    evidence = evidenceForHub(task, hub).filter((item) => tool === "web_search" ? item.tool === "web_search" : item.tool === (tool === "classics" ? "classics" : "team_kb"));
  }
  const numbered = evidence.map((item, index) => ({ ...item, id: `E${evidenceOffset + index + 1}` }));
  emit({ type: "tool_result", taskId: task.id, tool, count: numbered.length, evidenceIds: numbered.map((item) => item.id) });
  return { evidence: numbered, profiles: nextProfiles, anchors };
}

function localDraft(task: PMTask, evidence: PMEvidence[], layouts: SpatialLayout[], risks: string[]) {
  const cites = evidence.slice(0, 4).map((item) => `[${item.id}]`).join("");
  if (task.group === "设计") return `${task.job}。基于 ${layouts.flatMap((layout) => layout.nodes).length} 个真实空间节点形成路径与功能组合${cites}。${risks.length ? `需优先处理${risks.join("、")}。` : ""}`;
  if (task.group === "评估") return `${task.job}。已检查真实空间与证据链，优先关注坡度、保护边界、集散和利益冲突${cites}。`;
  return `${task.job}。已汇总可核验资料与空间指标${cites}，并保留待补证据。`;
}

async function runTask(task: PMTask, input: OrchestrationInput, profiles: MountainSpatialProfile[], signal: AbortSignal, emit: (event: PMEvent) => void, evidencePool: PMEvidence[]) {
  emit({ type: "task_start", task, round: 1 });
  let currentProfiles = profiles;
  const taskEvidence: PMEvidence[] = [];
  let evidenceOffset = evidencePool.length;
  for (const tool of task.tools) {
    const result = await callTool(task, tool, input, currentProfiles, signal, emit, evidenceOffset);
    taskEvidence.push(...result.evidence);
    evidenceOffset += result.evidence.length;
    currentProfiles = result.profiles;
  }
  const deduped = [...new Map(taskEvidence.map((item) => [`${item.title}|${item.url}|${item.excerpt.slice(0, 80)}`, item])).values()];
  const layouts = layoutFor(task, currentProfiles, currentProfiles.flatMap((profile) => profile.anchors));
  const risks = task.group === "评估" ? ["核心保护边界与建设控制地带需逐条核验", "大型活动需补充防洪、交通和噪声数据"] : [];
  let draft = localDraft(task, deduped, layouts, risks);
  if (input.personal && deduped.length) {
    try {
      const result = await complete(
        input.personal,
        "你是设计 PM 专业岗位。只依据给定证据写简洁、正面的中文工作稿，引用使用 [E编号]。不得编造坐标、法规、容量、山体名称或事实。研究范围只包含 mountains 列出的山体，不能把兼容线索或其他地点算进正式数量。未核实内容只标注‘待核’，不要反复写模板化免责声明。",
        JSON.stringify({
          task,
          mountains: input.mountains,
          evidence: deduped.map((item) => ({ id: item.id, title: item.title, excerpt: item.excerpt })),
        }),
        signal,
      );
      draft = result.answer.slice(0, 5000);
    } catch {
      // A local evidence-backed draft remains usable when a model call fails.
    }
  }
  evidencePool.push(...deduped);
  const result: PMTaskResult = {
    task,
    draft,
    evidence: deduped,
    ...(layouts.length ? { spatialLayout: layouts[0], spatialLayouts: layouts } : {}),
    ...(risks.length ? { risks } : {}),
  };
  emit({ type: "task_done", taskId: task.id, result });
  return { result, profiles: currentProfiles };
}

export function reflectAndReview(results: PMTaskResult[], input: Pick<OrchestrationInput, "question" | "forceReflection"> = { question: "" }): Reflection {
  if (input.forceReflection) {
    if (input.forceReflection === "reframe_problem") return { decision: "reframe_problem", reason: "证据显示原问题的空间或受益前提需要重构。", missingEvidence: ["原假设与真实保护边界的关系"], followUpQueries: [input.question + " 保护边界 替代场景"], reframe: `${input.question} 在保护边界与公共受益约束下如何形成低冲击方案？` };
    if (input.forceReflection === "continue_research") return { decision: "continue_research", reason: "评估环节暴露了可补齐的关键事实空白。", missingEvidence: ["现场交通与运营时段数据"], followUpQueries: [input.question + " 近期运营 交通 数据"] };
    return { decision: "complete_task", reason: "证据链已通过 PM 终审。", missingEvidence: [], followUpQueries: [] };
  }
  const evidence = results.flatMap((result) => result.evidence);
  const hasDesign = results.some((result) => result.task.group === "设计" && result.spatialLayout?.nodes.length);
  const hasReview = results.some((result) => result.task.group === "评估");
  if (!evidence.length) return { decision: "continue_research", reason: "证据池为空，需要先补充可核验资料。", missingEvidence: ["地方史料与真实空间数据"], followUpQueries: [input.question + " 规划 交通 文化"] };
  if (!hasDesign && hasReview) return { decision: "reframe_problem", reason: "现有证据未形成可落地空间方案，需要重构目标。", missingEvidence: ["真实节点与服务机制"], followUpQueries: [input.question + " 节点 路径 服务"], reframe: `${input.question} 如何在真实节点上形成可验证的公共机制？` };
  if (!hasReview) return { decision: "continue_research", reason: "尚未完成风险与反例审查。", missingEvidence: ["保护边界、生态和运营反例"], followUpQueries: [input.question + " 保护条例 反例"] };
  return { decision: "complete_task", reason: "证据链、空间锚点与评估审查已形成闭环。", missingEvidence: [], followUpQueries: [] };
}

function reportFrom(plan: PMPlan, results: PMTaskResult[], reflection: Reflection, evidence: PMEvidence[]): PMFinalReport {
  const layouts = results.flatMap((result) => result.spatialLayouts ?? (result.spatialLayout ? [result.spatialLayout] : []));
  const title = plan.question.includes("演唱会") ? "湘江沿岸山地演唱会选址与低冲击集散研究" : `${plan.question} · 设计 PM 协同研究报告`;
  const designDraft = results.find((result) => result.task.group === "设计")?.draft || "";
  const reviewDraft = results.find((result) => result.task.group === "评估")?.draft || "";
  const comparison = isComparison(plan.question, layouts.map((layout) => layout.mountain));
  const spatialProfiles = new Map<string, { flat: number; steep: number; anchors: number }>();
  for (const item of evidence) {
    if (item.tool !== "spatial_gis" || !item.objects?.[0] || typeof item.objects[0] !== "object") continue;
    const profile = item.objects[0] as { mountain?: unknown; slope?: { flatRatioUnder8Deg?: unknown; steepRatioOver25Deg?: unknown }; anchors?: unknown[] };
    const mountain = typeof profile.mountain === "string" ? profile.mountain : item.hill;
    if (!mountain || spatialProfiles.has(mountain)) continue;
    const flat = Number(profile.slope?.flatRatioUnder8Deg);
    const steep = Number(profile.slope?.steepRatioOver25Deg);
    if (!Number.isFinite(flat) || !Number.isFinite(steep)) continue;
    spatialProfiles.set(mountain, { flat, steep, anchors: Array.isArray(profile.anchors) ? profile.anchors.length : 0 });
  }
  const ranked = [...spatialProfiles.entries()].sort((a, b) => (b[1].flat - b[1].steep) - (a[1].flat - a[1].steep));
  const metricText = (name: string) => {
    const metric = spatialProfiles.get(name);
    return metric ? `${name}（平缓≤8° ${(metric.flat * 100).toFixed(1)}%，陡坡≥25° ${(metric.steep * 100).toFixed(1)}%，${metric.anchors} 个候选锚点）` : name;
  };
  const recommendation = comparison && ranked.length
    ? `空间初筛第一梯队为${ranked.slice(0, 2).map(([name]) => metricText(name)).join("、")}，第二梯队为${ranked.slice(2, 5).map(([name]) => metricText(name)).join("、")}。暂不进入首轮演出评估的是${ranked.slice(-2).map(([name]) => metricText(name)).join("、")}，硬理由是平缓区占比更低、陡坡占比更高或候选锚点不足。以上是 GIS 初筛，下一步仍须核验承载、保护红线、防洪、噪声和运营证据。`
    : "核心主张是把可追溯史料、真实空间节点和公共机制放进同一条设计链，用小尺度试点验证日常使用与长期运营。";
  const summary = [recommendation, designDraft || results[0]?.draft || "已完成设计 PM 研究编排。", reviewDraft ? `评估提醒：${reviewDraft.slice(0, 360)}` : ""].filter(Boolean).join(" ");
  return {
    title,
    executiveSummary: summary,
    sections: results.map((result) => ({ title: `${result.task.role} · ${result.task.group}`, text: result.draft, evidenceIds: result.evidence.map((item) => item.id) })),
    spatialLayout: layouts,
    pmReflectionSummary: `${reflection.reason}${reflection.reframe ? ` 重构为：${reflection.reframe}` : ""}`,
    fieldChecks: ["核对节点与现行保护边界", "在平日和高峰时段实测入口与步行路线", "访谈居民、师生、管理者和活动运营方"],
    evidence,
    plan,
    results,
  };
}

export async function runOrchestration(input: OrchestrationInput, onEvent: (event: PMEvent) => void = () => {}): Promise<OrchestrationRun> {
  const signal = input.signal ?? AbortSignal.timeout(180000);
  const events: PMEvent[] = [];
  const emit = (event: PMEvent) => { events.push(event); onEvent(event); };
  const maxRounds = Math.max(1, Math.min(input.maxRounds ?? 2, 3));
  let round = 0;
  let plan = buildOrchestrationPlan(input);
  const allResults: PMTaskResult[] = [];
  const evidencePool: PMEvidence[] = [];
  let reflection: Reflection = { decision: "continue_research", reason: "尚未开始", missingEvidence: [], followUpQueries: [] };
  while (round < maxRounds) {
    round++;
    emit({ type: "plan", plan, round });
    const completed = new Set<string>();
    const profiles: MountainSpatialProfile[] = [];
    let progress = true;
    while (progress) {
      progress = false;
      for (const task of plan.tasks) {
        if (completed.has(task.id) || task.dependsOn.some((dependency) => !completed.has(dependency))) continue;
        const result = await runTask(task, input, profiles, signal, emit, evidencePool);
        allResults.push(result.result);
        completed.add(task.id);
        progress = true;
      }
    }
    reflection = reflectAndReview(allResults, { question: input.question, forceReflection: round === 1 ? input.forceReflection : undefined });
    emit({ type: "pm_reflect", reflection, round });
    if (reflection.decision === "complete_task" || round >= maxRounds) break;
    emit({ type: "return_dispatch", reflection, round });
    const nextInput = { ...input, question: reflection.reframe || input.question, goal: reflection.reframe || input.goal, methods: [...(input.methods || []), "反例检验"] };
    plan = buildOrchestrationPlan(nextInput);
  }
  const deduped = [...new Map(evidencePool.map((item) => [`${item.title}|${item.url}|${item.excerpt.slice(0, 80)}`, item])).values()];
  const report = reportFrom(plan, allResults, reflection, deduped);
  emit({ type: "complete", report });
  return { report, events, rounds: round };
}

/** API-facing adapter used by the route. It keeps the HTTP vocabulary (places,
 * role and diagnosis) separate from the engine's compact input contract. */
export async function executePM(input: {
  question: string;
  places?: string[];
  role?: string;
  diagnosis?: { methodDecision?: { methods?: string[] }; reframedGoal?: string };
  personal?: Personal;
  signal?: AbortSignal;
  onEvent?: (event: PMEvent) => void;
}): Promise<OrchestrationRun> {
  return runOrchestration({
    question: input.question,
    mountains: input.places ?? [],
    goal: input.diagnosis?.reframedGoal,
    methods: input.diagnosis?.methodDecision?.methods,
    personal: input.personal,
    signal: input.signal,
  }, input.onEvent);
}
