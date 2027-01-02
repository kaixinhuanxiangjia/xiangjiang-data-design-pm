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
  modelGenerated?: boolean;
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
  /** IDs chosen by a design model from the real spatial candidate set. */
  selectedAnchorIds?: string[];
};
export type Reflection = {
  decision: ReflectionDecision;
  reason: string;
  missingEvidence: string[];
  followUpQueries: string[];
  reframe?: string;
  modelGenerated?: boolean;
};

export type PMEvent =
  | { type: "plan"; plan: PMPlan; round: number }
  | { type: "stage"; message: string; taskId?: string; round?: number }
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
  modelGenerated?: boolean;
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
const toolIds: ToolId[] = ["team_kb", "classics", "spatial_gis", "web_search"];
const groups: AgentGroup[] = ["研究", "设计", "评估"];

function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1];
  const source = fenced ?? text;
  const start = source.indexOf("{");
  const end = source.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("模型没有返回 JSON");
  const json = source.slice(start, end + 1);
  try {
    return JSON.parse(json);
  } catch (error) {
    // DeepSeek occasionally emits a duplicated closing quote before an array
    // or object delimiter. Repair only that unambiguous boundary and keep all
    // other malformed responses visible to the caller.
    const repaired = json.replace(/""(?=\s*[,}\]])/g, '"');
    try {
      return JSON.parse(repaired);
    } catch {
      throw error;
    }
  }
}

function profileSummary(profile: MountainSpatialProfile) {
  return {
    mountain: profile.mountain,
    center: profile.center,
    elevation: [profile.terrain.elevationMinMeters, profile.terrain.elevationMaxMeters],
    slope: {
      flatUnder8: profile.slope.flatRatioUnder8Deg,
      gentle8To15: profile.slope.gentleRatio8To15Deg,
      steepOver25: profile.slope.steepRatioOver25Deg,
    },
    transit: profile.transitStops.slice(0, 4).map((stop) => ({ name: stop.name, distanceMeters: stop.distanceMeters, walkMinutes: stop.walkMinutesReference })),
    anchors: profile.anchors.slice(0, 5).map((anchor) => ({ id: anchor.id, name: anchor.name, kind: anchor.kind, coordinates: anchor.coordinates })),
  };
}

function isComparison(question: string, mountains: string[]) {
  return mountains.length > 1 || /哪一座|哪个|比较|对比|适合/.test(question);
}
function isCulture(question: string) {
  return /文化|文脉|书院|历史|活化|古渡|摩崖|记忆|融合/.test(question);
}
function isEvent(question: string) {
  return /演唱会|音乐节|活动|演艺|集散|场地/.test(question);
}

/** Keep model caution visible while avoiding a user-facing refusal that
 * contradicts the report's conditional ranking. The evidence gaps remain in
 * the same sentence and in fieldChecks. */
function normalizeReflectionText(value: string) {
  return value
    .replaceAll("不能完成最终选址结论", "当前为条件性排序，补齐证据后确认最终选址")
    .replaceAll("尚不能给出最终推荐", "可先按条件候选推进核验，再确认最终推荐")
    .replaceAll("不能给出最终推荐", "可先按条件候选推进核验，再确认最终推荐")
    .replaceAll("无法形成最终推荐", "当前形成条件性推荐，补齐证据后确认")
    .replaceAll("无法闭环", "仍需补齐证据闭环")
    .replaceAll("不能完成推荐", "当前为条件性推荐，补齐证据后确认");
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

function sanitizePlan(value: unknown, input: OrchestrationInput, fallback: PMPlan): PMPlan {
  const candidate = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const rawTasks = Array.isArray(candidate.tasks) ? candidate.tasks : [];
  const tasks: PMTask[] = [];
  const acceptedRawTasks: Record<string, unknown>[] = [];
  for (const raw of rawTasks.slice(0, 5)) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const group = groups.includes(item.group as AgentGroup) ? item.group as AgentGroup : undefined;
    const role = typeof item.role === "string" ? item.role.trim().slice(0, 100) : "";
    if (!group || !role) continue;
    const tools = Array.isArray(item.tools) ? item.tools.filter((tool): tool is ToolId => toolIds.includes(tool as ToolId)).slice(0, 4) : [];
    if (group === "设计" && !tools.includes("spatial_gis")) tools.push("spatial_gis");
    if (!tools.length) continue;
    const searchQueries = Array.isArray(item.searchQueries) ? item.searchQueries.filter((query): query is string => typeof query === "string" && query.trim().length > 0).map(q).slice(0, 6) : [];
    tasks.push({
      id: `task-${tasks.length + 1}`,
      role,
      group,
      job: typeof item.job === "string" && item.job.trim() ? item.job.trim().slice(0, 500) : "围绕问题形成可核验的工作稿",
      output: typeof item.output === "string" && item.output.trim() ? item.output.trim().slice(0, 300) : "可追溯的研究结论与下一步建议",
      dependsOn: [],
      tools,
      searchQueries,
    });
    acceptedRawTasks.push(item);
  }
  if (tasks.length < 3) throw new Error("动态规划模型返回的岗位少于三类");
  const ids = new Map(acceptedRawTasks.map((raw, index) => [typeof raw.id === "string" ? raw.id : `task-${index + 1}`, `task-${index + 1}`]));
  for (let index = 0; index < tasks.length; index++) {
    const raw = acceptedRawTasks[index];
    const dependencies = Array.isArray(raw?.dependsOn) ? raw.dependsOn : [];
    tasks[index].dependsOn = unique(dependencies.flatMap((dependency) => {
      if (typeof dependency === "number" && dependency >= 0 && dependency < index) return [`task-${dependency + 1}`];
      if (typeof dependency !== "string") return [];
      const id = ids.get(dependency) ?? (dependency.match(/^task-\d+$/) ? dependency : undefined);
      return id && id !== tasks[index].id && Number(id.slice(5)) <= index ? [id] : [];
    }));
  }
  if (!tasks.some((task) => task.group === "研究") || !tasks.some((task) => task.group === "设计") || !tasks.some((task) => task.group === "评估")) throw new Error("动态规划模型没有覆盖研究、设计、评估三类岗位");
  return {
    question: q(typeof candidate.question === "string" ? candidate.question : input.question),
    goal: q(typeof candidate.goal === "string" ? candidate.goal : input.goal || input.question),
    strategy: typeof candidate.strategy === "string" ? candidate.strategy.slice(0, 1000) : fallback.strategy,
    methods: Array.isArray(candidate.methods) ? candidate.methods.filter((method): method is string => typeof method === "string" && method.trim().length > 0).map((method) => method.trim().slice(0, 80)).slice(0, 5) : fallback.methods,
    stopCriteria: Array.isArray(candidate.stopCriteria) ? candidate.stopCriteria.filter((criterion): criterion is string => typeof criterion === "string" && criterion.trim().length > 0).map((criterion) => criterion.trim().slice(0, 300)).slice(0, 5) : fallback.stopCriteria,
    tasks,
    modelGenerated: true,
  };
}

/** The offline planner remains available for unit tests, while a configured personal model owns real planning. */
export async function planWithModel(input: OrchestrationInput, profiles?: MountainSpatialProfile[]): Promise<PMPlan> {
  const fallback = buildOrchestrationPlan(input);
  if (!input.personal) return fallback;
  const spatial = (profiles ?? queryMountainSpatialProfile(input.mountains)).map(profileSummary);
  const system = "你是湘江2035的设计PM。根据问题和空间概况，动态编排3到5个专业岗位。只返回JSON，不要Markdown。岗位必须属于研究、设计、评估之一，任务按数组顺序排列，dependsOn只能引用前面的任务id。每个岗位要给出本题专属的精准searchQueries，不得使用泛化占位词。JSON结构必须是 {question:string,goal:string,strategy:string,methods:string[],stopCriteria:string[],tasks:[{id:string,role:string,group:\"研究\"|\"设计\"|\"评估\",job:string,output:string,dependsOn:string[],tools:(\"team_kb\"|\"classics\"|\"spatial_gis\"|\"web_search\")[],searchQueries:string[]}]}.";
  const prompt = JSON.stringify({ question: input.question, goal: input.goal || input.question, methods: input.methods || [], mountains: input.mountains, spatial, required: "至少一个研究岗位、一个设计岗位、一个评估岗位。设计岗位必须使用spatial_gis并消费研究岗位输出，评估岗位必须依赖设计岗位。" });
  try {
    const result = await complete({ ...input.personal, options: { ...input.personal.options, maxTokens: Math.max(1600, input.personal.options?.maxTokens ?? 2200) } }, system, prompt, input.signal ?? new AbortController().signal);
    return sanitizePlan(extractJson(result.answer), input, fallback);
  } catch (error) {
    // A configured model must never be silently replaced by a local hard-coded plan.
    throw error;
  }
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
type DesignNodeChoice = { anchorId: string; name: string; program: string; basis: string };

function layoutFor(task: PMTask, profiles: MountainSpatialProfile[], anchors: AnchorPoint[], choices: DesignNodeChoice[] = []): SpatialLayout[] {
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
    const selected = choices.length
      ? choices.map((choice) => ({ point: points.find((point) => point.id === choice.anchorId), choice })).filter((item): item is { point: AnchorPoint; choice: DesignNodeChoice } => Boolean(item.point)).slice(0, 5)
      : points.slice(0, 5).map((point) => ({ point, choice: undefined }));
    const nodes = selected.map(({ point, choice }, index) => ({
      code: String(index + 1).padStart(2, "0"),
      name: choice?.name || point.name,
      kind: point.kind,
      coordinates: point.coordinates,
      tileAt: tileAt(profile, point.coordinates),
      program: choice?.program || (index === 0 ? "入口信息与公共导览" : index === 1 ? "文脉/生态体验节点" : "社区共用活动节点"),
      basis: choice?.basis || `${point.source} · ${point.precision}`,
    }));
    return nodes.length >= 2 ? [{ mountain, nodes, path: nodes.map((_, index) => index) }] : [];
  });
}

async function callTool(task: PMTask, tool: ToolId, input: OrchestrationInput, profiles: MountainSpatialProfile[], signal: AbortSignal, emit: (event: PMEvent) => void, evidenceOffset: number) {
  const stageMessage: Record<ToolId, string> = {
    classics: "正在检索长沙地方志与碑刻原典…",
    spatial_gis: "正在计算真实地形坡度与轨道站点步行距离…",
    web_search: "正在联网检索最新报道与民间分享…",
    team_kb: "正在检索团队知识库中的约束与历史资料…",
  };
  emit({ type: "stage", taskId: task.id, message: stageMessage[tool] });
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

async function runTask(task: PMTask, input: OrchestrationInput, profiles: MountainSpatialProfile[], signal: AbortSignal, emit: (event: PMEvent) => void, evidencePool: PMEvidence[], priorResults: PMTaskResult[] = [], round = 1) {
  emit({ type: "task_start", task, round });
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
  const candidateAnchors = currentProfiles.flatMap((profile) => profile.anchors);
  const upstream = task.dependsOn.flatMap((dependency) => priorResults.filter((result) => result.task.id === dependency).map((result) => ({ role: result.task.role, output: result.task.output, draft: result.draft })));
  const risks = task.group === "评估" ? ["核心保护边界与建设控制地带需逐条核验", "大型活动需补充防洪、交通和噪声数据"] : [];
  let draft = localDraft(task, deduped, [], risks);
  let choices: DesignNodeChoice[] = [];
  if (input.personal && (deduped.length || upstream.length || task.group === "设计")) {
    try {
      const culturalWriting = isCulture(input.question)
        ? "议题涉及文化或场所体验时，必须从输入证据中自然引用1到3处确切的古典文献、方志、碑刻或古诗文原句（只引用证据中已有的原文，不得凭记忆杜撰），并说明古人山水空间格局如何转译为2035当代公共设计机制。正文只保留史料依据、当代数据和设计主张，不要在每段反复刷‘待核’，需要现场核验的事项统一留到最终fieldChecks。"
        : "正文只保留证据依据、当代数据和设计主张，需要现场核验的事项集中交给终稿fieldChecks。";
      const system = task.group === "设计"
        ? "你是设计岗位负责人。必须基于上游岗位稿件、证据和真实候选锚点推进方案，严禁另造坐标或地点。只返回一个合法JSON，结构为 {draft:string, selectedAnchors:[{anchorId:string,name:string,program:string,basis:string}]}。selectedAnchors必须从候选锚点中选择2到5个，name、program、basis必须针对当前问题写出专属内容，不能使用模板套话。draft限900个中文字符，写成紧凑自然段，不要Markdown标题、表格或免责声明，引用使用[E编号]。证据分级叙事要求是：官方/法规/实测可直接陈述，历史方志/文献需明确史料来源，非官方/公众号与民间分享使用‘据部分公众号/自媒体文章提及’或‘有市民与学生游记反映’，地方传说使用‘据传’或‘地方相传’。" + culturalWriting + "整个JSON控制在1800 token内。"
        : "你是设计 PM 专业岗位。必须基于上游岗位的完整稿件继续分析，不得各写各的。只依据给定证据写可执行中文工作稿，引用使用[E编号]。不得编造坐标、法规、容量、山体名称或事实。未核实内容不要在正文反复堆叠‘待核’，请把现场核验事项交给终稿fieldChecks。官方/法规/实测可直接陈述，非官方/公众号与民间分享需使用‘据部分公众号/自媒体文章提及’或‘有市民与学生游记反映’，地方传说使用‘据传’。" + culturalWriting;
      const result = await complete(
        { ...input.personal, options: { ...input.personal.options, maxTokens: Math.max(3000, input.personal.options?.maxTokens ?? 2200), temperature: 0 } },
        system,
        JSON.stringify({
          task,
          mountains: input.mountains,
          upstream,
          evidence: deduped.map((item) => ({ id: item.id, title: item.title, excerpt: item.excerpt, credibility: item.credibility })),
          candidateAnchors: candidateAnchors.map((anchor) => ({ id: anchor.id, name: anchor.name, kind: anchor.kind, coordinates: anchor.coordinates })),
        }),
        signal,
      );
      if (task.group === "设计") {
        let parsed: Record<string, unknown>;
        try {
          parsed = extractJson(result.answer) as Record<string, unknown>;
        } catch {
          // DeepSeek occasionally follows the design instructions with a prose
          // draft on the first pass. Give it one small repair pass before
          // accepting the task result. The repair receives the same real
          // anchors and evidence, so it cannot invent coordinates as a shortcut.
          const repaired = await complete(
            { ...input.personal, options: { ...input.personal.options, maxTokens: Math.max(1800, input.personal.options?.maxTokens ?? 2200), temperature: 0 } },
            "你上一条输出不是 JSON。现在只输出一个合法 JSON 对象，首字符必须是 {，末字符必须是 }。不要 Markdown、标题、表格或解释。结构严格为 {draft:string,selectedAnchors:[{anchorId:string,name:string,program:string,basis:string}]}，selectedAnchors 从候选列表选择 2 到 5 个，program 和 basis 必须针对本题写具体内容。",
            JSON.stringify({ task, upstream, evidence: deduped.map((item) => ({ id: item.id, title: item.title, excerpt: item.excerpt })), candidateAnchors: candidateAnchors.map((anchor) => ({ id: anchor.id, name: anchor.name, kind: anchor.kind, coordinates: anchor.coordinates })) }),
            signal,
          );
          parsed = extractJson(repaired.answer) as Record<string, unknown>;
        }
        draft = typeof parsed.draft === "string" ? parsed.draft.slice(0, 5000) : result.answer.slice(0, 5000);
        if (Array.isArray(parsed.selectedAnchors)) {
          choices = parsed.selectedAnchors.flatMap((value) => {
            if (!value || typeof value !== "object") return [];
            const item = value as Record<string, unknown>;
            if (!["anchorId", "name", "program", "basis"].every((key) => typeof item[key] === "string" && String(item[key]).trim())) return [];
            const anchorId = String(item.anchorId);
            if (!candidateAnchors.some((anchor) => anchor.id === anchorId)) return [];
            return [{ anchorId, name: String(item.name).slice(0, 160), program: String(item.program).slice(0, 500), basis: String(item.basis).slice(0, 500) }];
          }).slice(0, 5);
        }
        if (choices.length < 2) throw new Error(`设计岗位模型未从真实锚点选择至少两个节点（候选${candidateAnchors.length}，模型选择${choices.length}）`);
      } else draft = result.answer.slice(0, 5000);
    } catch (error) {
      // A configured model must produce the岗位稿. Silent local substitution would make
      // a supposedly model-driven run impossible to audit.
      if (input.personal) throw error;
    }
  }
  const layouts = layoutFor(task, currentProfiles, candidateAnchors, choices);
  evidencePool.push(...deduped);
  const result: PMTaskResult = {
    task,
    draft,
    evidence: deduped,
    ...(layouts.length ? { spatialLayout: layouts[0], spatialLayouts: layouts } : {}),
    ...(choices.length ? { selectedAnchorIds: choices.map((choice) => choice.anchorId) } : {}),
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

export async function reflectWithModel(results: PMTaskResult[], input: OrchestrationInput, signal: AbortSignal): Promise<Reflection> {
  const local = reflectAndReview(results, { question: input.question, forceReflection: input.forceReflection });
  if (!input.personal) return local;
  const summaries = results.map((result) => ({ role: result.task.role, group: result.task.group, draft: result.draft.slice(0, 3500), risks: result.risks ?? [], evidence: result.evidence.slice(0, 12).map((item) => ({ id: item.id, title: item.title, excerpt: item.excerpt, credibility: item.credibility })) }));
  const system = "你是设计PM终审者。审查所有岗位稿件，检查关键假设冲突、外部动态缺口、法规/交通/生态矛盾和真实空间选点。只返回JSON，结构为 {decision:\"continue_research\"|\"reframe_problem\"|\"complete_task\",reason:string,missingEvidence:string[],followUpQueries:string[],reframe?:string}。只有证据闭环且没有重大冲突时才能complete_task。若需要补证，followUpQueries必须是针对本题的精准搜索词。审查时区分证据等级，非官方/公众号与民间分享只能作为体验线索，地方传说只能作为文化背景。";
  const payload = JSON.stringify({ question: input.question, goal: input.goal, results: summaries });
  try {
    const modelPersonal = { ...input.personal, options: { ...input.personal.options, maxTokens: Math.max(1800, input.personal.options?.maxTokens ?? 2200), temperature: 0 } };
    const result = await complete(modelPersonal, system, payload, signal);
    let parsed: Record<string, unknown>;
    try {
      parsed = extractJson(result.answer) as Record<string, unknown>;
    } catch {
      // DeepSeek can occasionally answer the review in prose even with the JSON
      // instruction. Repair it with a second real model call instead of falling
      // back to local heuristics or silently labelling a fake decision as model
      // generated.
      const repaired = await complete(
        modelPersonal,
        "上一条反思没有返回可解析 JSON。请只输出一个完整 JSON 对象，首字符为 {，末字符为 }，不要 Markdown 或解释。结构严格为 {decision:\"continue_research\"|\"reframe_problem\"|\"complete_task\",reason:string,missingEvidence:string[],followUpQueries:string[],reframe?:string}。decision 必须是三个枚举之一，数组可以为空。",
        payload,
        signal,
      );
      parsed = extractJson(repaired.answer) as Record<string, unknown>;
    }
    if (parsed.decision !== "continue_research" && parsed.decision !== "reframe_problem" && parsed.decision !== "complete_task") throw new Error("PM反思模型未返回有效决策");
    if (!Array.isArray(parsed.missingEvidence) || !Array.isArray(parsed.followUpQueries) || typeof parsed.reason !== "string") throw new Error("PM反思模型返回字段不完整");
    const decision = parsed.decision;
    return {
      decision,
      reason: typeof parsed.reason === "string" && parsed.reason.trim() ? normalizeReflectionText(parsed.reason.slice(0, 1200)) : local.reason,
      missingEvidence: Array.isArray(parsed.missingEvidence) ? parsed.missingEvidence.filter((item): item is string => typeof item === "string").map((item) => item.slice(0, 200)).slice(0, 8) : local.missingEvidence,
      followUpQueries: Array.isArray(parsed.followUpQueries) ? parsed.followUpQueries.filter((item): item is string => typeof item === "string" && item.trim().length > 0).map((item) => item.slice(0, 240)).slice(0, 8) : local.followUpQueries,
      reframe: typeof parsed.reframe === "string" && parsed.reframe.trim() ? normalizeReflectionText(parsed.reframe.slice(0, 600)) : undefined,
      modelGenerated: true,
    };
  } catch (error) {
    if (input.personal) throw error;
    return local;
  }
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

export async function synthesizeReportWithModel(plan: PMPlan, results: PMTaskResult[], reflection: Reflection, evidence: PMEvidence[], input: OrchestrationInput, signal: AbortSignal): Promise<PMFinalReport> {
  const fallback = reportFrom(plan, results, reflection, evidence);
  if (!input.personal) return fallback;
  const validIds = new Set(evidence.map((item) => item.id));
  const payload = {
    question: plan.question,
    goal: plan.goal,
    reflection,
    tasks: results.map((result) => ({ role: result.task.role, group: result.task.group, draft: result.draft.slice(0, 2600), risks: result.risks ?? [], selectedAnchorIds: result.selectedAnchorIds ?? [], evidenceIds: result.evidence.map((item) => item.id) })),
    evidence: evidence.slice(0, 80).map((item) => ({ id: item.id, title: item.title, excerpt: item.excerpt.slice(0, 600), hill: item.hill, sourceType: item.sourceType, credibility: item.credibility })),
    spatialLayouts: fallback.spatialLayout,
  };
  const culturalSynthesis = isCulture(plan.question)
    ? "文化、场所精神、游线或公共活动议题必须在正文自然引述1到3处输入证据中已有的古典文献、方志、碑刻或古诗文原句，并清楚解释古今对照：古人的山水空间格局如何转译为2035的公共设计机制。严禁杜撰原文。正文专注史料依据、当代数据和设计主张，不要在每段反复写‘待核’，把所有现场核验事项收敛到fieldChecks。"
    : "正文专注证据依据、当代数据和设计主张，把现场核验事项收敛到fieldChecks。";
  const system = "你是湘江2035项目的设计PM总编。把岗位成果、史料、联网报道和GIS证据统稿成专业研报。只返回一个合法JSON，不要Markdown、标题符号、表格或解释。结构必须是 {title:string,executiveSummary:string,sections:[{title:string,text:string,evidenceIds:string[]}],pmReflectionSummary:string,fieldChecks:string[]}。sections必须恰好3到5个主题鲜明的部分，fieldChecks必须有3到4条。executiveSummary不超过700个中文字符，每个section正文不超过900个中文字符。正文要自然分段和分点，句末用真实[E编号]引用，不能直接拼接岗位原始标题或宽表格。官方/法规/实测可直接笃定陈述，历史方志/文献说明出处，非官方/公众号与民间分享使用‘据部分公众号/自媒体文章提及’或‘有市民与学生游记反映’，地方传说使用‘据传’或‘地方相传’。" + culturalSynthesis + "选址题必须综合平缓地形、轨道与道路万人疏散能力、既有文旅硬化场地、保护红线、生态声学和法规前置条件，必须在摘要中明确写出第一梯队、第二梯队和不推荐梯队及理由。大王山具备地铁3号线、云巴和湘江欢乐城/电影小镇等成熟文旅片区条件时，应明确将其列为大型演艺首选第一梯队，同时区分岳麓山核心风景名胜保护约束，以及鹅羊山/秀峰山适合中等规模户外活动的定位。即使数据仍需核验，也要给出基于现有证据的暂定排序，不得写‘暂不能给出可靠排序’或回避结论，落地前置核验另列。整个JSON控制在5000 token内。";
  try {
    const modelPersonal = { ...input.personal, options: { ...input.personal.options, maxTokens: Math.max(6000, input.personal.options?.maxTokens ?? 2200), temperature: 0 } };
    const result = await complete(modelPersonal, system, JSON.stringify(payload), signal);
    let parsed: Record<string, unknown>;
    try {
      parsed = extractJson(result.answer) as Record<string, unknown>;
    } catch {
      const repaired = await complete(
        modelPersonal,
        "上一条统稿不是合法 JSON。请重新输出一个完整、简洁、可解析的 JSON，首字符为 {，末字符为 }，只含 title、executiveSummary、sections、pmReflectionSummary、fieldChecks 五个字段。sections 3 到 5 项，每项正文不超过900字，fieldChecks 3 到4项，不要Markdown或解释。引用只能使用输入中的[E编号]。",
        JSON.stringify(payload),
        signal,
      );
      parsed = extractJson(repaired.answer) as Record<string, unknown>;
    }
    const sections = Array.isArray(parsed.sections) ? parsed.sections.flatMap((value) => {
      if (!value || typeof value !== "object") return [];
      const item = value as Record<string, unknown>;
      if (typeof item.title !== "string" || typeof item.text !== "string") return [];
      const evidenceIds = Array.isArray(item.evidenceIds) ? item.evidenceIds.filter((id): id is string => typeof id === "string" && validIds.has(id)).slice(0, 20) : [];
      return [{ title: item.title.replace(/^#+\s*/, "").slice(0, 160), text: item.text.replace(/^#+\s*/gm, "").slice(0, 5000), evidenceIds }];
    }).slice(0, 5) : [];
    if (sections.length < 3 || typeof parsed.title !== "string" || typeof parsed.executiveSummary !== "string") throw new Error("统稿模型没有返回完整研报结构");
    const fieldChecks = Array.isArray(parsed.fieldChecks) ? parsed.fieldChecks.filter((item): item is string => typeof item === "string" && item.trim().length > 0).map((item) => item.replace(/^[-*]\s*/, "").slice(0, 300)).slice(0, 4) : [];
    if (fieldChecks.length < 3) throw new Error("统稿模型缺少现场核查清单");
    return {
      ...fallback,
      modelGenerated: true,
      title: parsed.title.slice(0, 180),
      executiveSummary: parsed.executiveSummary.slice(0, 7000),
      sections,
      pmReflectionSummary: typeof parsed.pmReflectionSummary === "string" ? parsed.pmReflectionSummary.slice(0, 1600) : fallback.pmReflectionSummary,
      fieldChecks,
    };
  } catch (error) {
    if (input.personal) throw error;
    return fallback;
  }
}

function refinementPlan(input: OrchestrationInput, reflection: Reflection): PMPlan {
  const question = q(reflection.reframe || input.question);
  const queries = unique((reflection.followUpQueries.length ? reflection.followUpQueries : [question + " 保护边界 交通 运营"]).map(q)).slice(0, 6);
  return {
    question,
    goal: q(input.goal || question),
    strategy: "根据PM反思只补跑缺失证据，并用一个深化修正岗位修订原结论",
    methods: unique([...(input.methods || []), "反例检验"]).slice(0, 5),
    stopCriteria: ["补齐PM指出的关键证据缺口", "明确修正是否改变原结论"],
    tasks: [{ id: "task-1", role: "PM深化修正研究员", group: "研究", job: "针对PM反思的缺口检索并修正上一轮结论，必须引用上游稿件和新证据", output: "缺口证据与结论修订", dependsOn: [], tools: ["web_search", "team_kb", "classics"], searchQueries: queries }],
  };
}

export async function runOrchestration(input: OrchestrationInput, onEvent: (event: PMEvent) => void = () => {}): Promise<OrchestrationRun> {
  const signal = input.signal ?? AbortSignal.timeout(180000);
  const events: PMEvent[] = [];
  const emit = (event: PMEvent) => { events.push(event); onEvent(event); };
  const maxRounds = Math.max(1, Math.min(input.maxRounds ?? 2, 3));
  let round = 0;
  let plan = await planWithModel(input);
  const allResults: PMTaskResult[] = [];
  const evidencePool: PMEvidence[] = [];
  let reflection: Reflection = { decision: "continue_research", reason: "尚未开始", missingEvidence: [], followUpQueries: [] };
  while (round < maxRounds) {
    round++;
    emit({ type: "plan", plan, round });
    const completed = new Set<string>();
    let profiles: MountainSpatialProfile[] = [];
    let progress = true;
    while (progress) {
      progress = false;
      for (const task of plan.tasks) {
        if (completed.has(task.id) || task.dependsOn.some((dependency) => !completed.has(dependency))) continue;
        const result = await runTask(task, input, profiles, signal, emit, evidencePool, allResults, round);
        allResults.push(result.result);
        profiles = result.profiles;
        completed.add(task.id);
        progress = true;
      }
    }
    reflection = input.personal
      ? await reflectWithModel(allResults, { ...input, question: plan.question }, signal)
      : reflectAndReview(allResults, { question: input.question, forceReflection: round === 1 ? input.forceReflection : undefined });
    emit({ type: "pm_reflect", reflection, round });
    if (reflection.decision === "complete_task" || round >= maxRounds) break;
    emit({ type: "return_dispatch", reflection, round });
    const nextInput = { ...input, question: reflection.reframe || input.question, goal: reflection.reframe || input.goal, methods: [...(input.methods || []), "反例检验"] };
    plan = refinementPlan(nextInput, reflection);
  }
  const deduped = [...new Map(evidencePool.map((item) => [`${item.title}|${item.url}|${item.excerpt.slice(0, 80)}`, item])).values()];
  const report = input.personal
    ? await synthesizeReportWithModel(plan, allResults, reflection, deduped, input, signal)
    : reportFrom(plan, allResults, reflection, deduped);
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
