import { z } from "zod";
import { complete } from "../agent-studio/model-service";
import type { Personal } from "../agent-studio/personal";
import { searchClassics } from "./classics";
import { library } from "./methods";
import { queryMountainSpatialProfile } from "./spatial-tool";

const directionSchema = z.object({
  id: z.string().min(1).max(60),
  label: z.string().min(1).max(80),
  rationale: z.string().min(1).max(800),
  reframedGoal: z.string().min(1).max(600),
});

const methodDecisionSchema = z.object({
  methods: z.array(z.string().min(1).max(60)).min(2).max(3),
  whySelected: z.string().min(1).max(1000),
  researchPath: z.string().min(1).max(1200),
  depth: z.enum(["事实核验", "深度研究与比较", "空间与服务系统设计"]),
  stopCriteria: z.string().min(1).max(1000),
});

export const pmDiagnosisSchema = z.object({
  question: z.string().min(1).max(800),
  mountains: z.array(z.string().min(1).max(40)).max(11),
  role: z.string().min(1).max(40),
  fastFactOnly: z.boolean(),
  userIntent: z.string().min(1).max(800),
  coreTensionAndAssumptions: z.string().min(1).max(1400),
  needsClarification: z.boolean(),
  clarifyQuestion: z.string().max(500),
  directions: z.array(directionSchema).length(3),
  methodDecision: methodDecisionSchema,
  context: z.object({
    spatial: z.array(z.unknown()),
    classics: z.array(z.object({
      title: z.string(),
      keywords: z.array(z.string()),
      hills: z.array(z.string()),
    })),
  }),
  modelUsed: z.string().min(1),
  fallbackUsed: z.boolean(),
});

export type PMDiagnosis = z.infer<typeof pmDiagnosisSchema>;
export type DiagnosisInput = {
  question: string;
  places?: string[];
  role?: string;
  personal?: Personal;
  signal?: AbortSignal;
};

const intentHints = [
  "选址", "比较", "哪一座", "哪座", "适合", "演唱会", "活动", "改造", "设计", "融合", "活化", "服务", "运营", "社会创新", "规划", "慢行", "公共空间",
];
const factHints = ["海拔", "高度", "多高", "高多少", "坐标", "经纬度", "哪个入口", "对应哪个站", "几号线", "距离", "步行几分钟", "面积"];
const cleanQuestion = (value: string) => value.normalize("NFKC").replace(/\s+/g, " ").trim();

function compactClarify(question: string, places: string[], candidate = "") {
  const raw = cleanQuestion(candidate).replace(/[\r\n]+/g, "");
  const place = places[0] || (question.match(/岳麓山|大王山|书堂山|鹅羊山|秀峰山|谷山|凤凰山|天马山|狮峰山|昭山|麻潭山/)?.[0] ?? "目标山体");
  // Preserve a sharp model insight up to 88 characters. The model may use one
  // sentence with a question mark instead of the older two-sentence template,
  // and multi-mountain questions can name their target set in the prompt
  // without repeating one mountain name in the copy.
  if (raw.length <= 88 && /[？?]$/.test(raw) && (raw.includes(place) || places.length > 1)) return raw;
  if (/湖南大学|湖大|岳麓书院|爱晚亭|融合|校园/.test(question)) {
    return `核心矛盾：${place}游客流线与师生日常流线相挤。先从校园—山脚分流与共享切入，可以吗？`;
  }
  if (/演唱会|音乐节|演艺|活动|选址/.test(question)) {
    return `核心矛盾：活动规模与${place}承载、生态红线相撞。先从集散承载切入，可以吗？`;
  }
  if (/文化|历史|文脉|古渡|书院/.test(question)) {
    return `核心矛盾：${place}游客打卡与居民日常使用相挤。先从日常共享切入，可以吗？`;
  }
  return `核心矛盾：${place}使用需求与保护边界相撞。先从可达性与承载切入，可以吗？`;
}

/** Keep this gate deliberately narrow. Open-ended research always goes to PM diagnosis. */
export function isFastFactQuery(question: string) {
  const q = cleanQuestion(question);
  if (q.length < 4 || q.length > 42 || intentHints.some((hint) => q.includes(hint))) return false;
  const fact = factHints.some((hint) => q.includes(hint));
  const clauses = q.split(/[，,。；;、]/).filter(Boolean).length;
  return fact && clauses <= 2;
}

function methodName(id: string) {
  return library[id as keyof typeof library]?.name ?? id;
}

function selectMethods(question: string): string[] {
  const q = cleanQuestion(question);
  if (/[哪何].{0,8}(山|地|方案)|比较|对比|选址|适合/.test(q)) return ["compare", "survey", "premortem"];
  if (/设计|融合|活化|改造|服务|运营|活动|演唱会|公共空间/.test(q)) return ["discover", "service", "prototype"];
  return ["survey", "discover", "test"];
}

function contextFor(places: string[]) {
  const spatial = places.length ? queryMountainSpatialProfile(places).map((profile) => ({
    mountain: profile.mountain,
    elevation: [profile.terrain.elevationMinMeters, profile.terrain.elevationMaxMeters],
    flatRatioUnder8Deg: profile.terrain.flatRatioUnder8Deg,
    steepRatioOver25Deg: profile.terrain.steepRatioOver25Deg,
    transitStops: profile.transitStops.slice(0, 3).map((stop) => stop.name),
    anchors: profile.anchors.slice(0, 4).map((anchor) => anchor.name),
  })) : [];
  const records = searchClassics("历史 文脉 空间", places, 12).map((item) => ({
    title: item.title,
    keywords: item.keywords,
    hills: item.hills,
  }));
  return { spatial, classics: records };
}

function fallbackDirections(question: string, places: string[]) {
  const mountainText = places.length ? places.join("、") : "目标山体";
  const comparison = /哪|比较|对比|选址|适合/.test(question);
  if (comparison) {
    return [
      { id: "capacity-access", label: "集散承载与可达性", rationale: "把瞬时客流、站点步行和路网承载放在同一张表里，先淘汰交通与安全边界不成立的山体。", reframedGoal: `比较${mountainText}在大型活动集散、公共交通接驳和疏散路径上的真实承载差异。` },
      { id: "ecology-culture", label: "保护边界与场地气质", rationale: "把保护等级、坡度和文脉敏感点作为先决条件，避免用单一客流指标覆盖生态与文化代价。", reframedGoal: `在保护红线、坡度分级和历史文脉约束下筛选可承载活动的低冲击场地。` },
      { id: "local-benefit", label: "社区收益与持续运营", rationale: "演出或活动的价值要落到居民、经营者和公共服务的长期收益，而不是只看一场活动的规模。", reframedGoal: `比较不同山体的活动运营机制、社区受益路径和淡季公共使用可能性。` },
    ];
  }
  return [
    { id: "daily-life", label: "日常使用与空间联系", rationale: "先观察不同使用者的真实路线、停留和冲突，把问题落到一段可被验证的日常场景。", reframedGoal: `研究${mountainText}如何在日常通行、停留和公共活动之间形成更清晰的空间联系。` },
    { id: "heritage-mechanism", label: "文脉转译与公共机制", rationale: "把史料中的地点、人物和行动方式转译成今天可参与、可持续的公共机制，而不是复述文化符号。", reframedGoal: `研究${mountainText}的文脉资源如何转化为当代公共学习、交往或服务机制。` },
    { id: "pilot-service", label: "小尺度试点与反馈", rationale: "从一个真实节点和一条具体旅程开始，用低成本试点检验设计是否改善体验并产生可持续运营条件。", reframedGoal: `为${mountainText}提出一个有真实落点的空间—服务试点，并定义可观察的反馈指标。` },
  ];
}

function fallbackDiagnosis(question: string, places: string[], role: string, context: ReturnType<typeof contextFor>): PMDiagnosis {
  const methods = selectMethods(question);
  const directions = fallbackDirections(question, places);
  const comparison = directions[0].id === "capacity-access";
  return pmDiagnosisSchema.parse({
    question,
    mountains: places,
    role,
    fastFactOnly: false,
    userIntent: comparison ? "在多个山体中选择一个具备真实承载条件且能形成公共价值的活动场地。" : "把一个开放式山体议题收束为可验证的空间、文化与机制研究命题。",
    coreTensionAndAssumptions: comparison
      ? "问题把‘适合’默认为场地容量，但大型活动还同时受到交通集散、生态坡度、文化保护和社区收益的约束。"
      : "问题表面上要求一个空间答案，背后同时牵涉使用者日常、山江文脉和长期运营机制，不能把单个地标或一次活动当成整体结论。",
    needsClarification: true,
    clarifyQuestion: compactClarify(question, places),
    directions,
    methodDecision: {
      methods,
      whySelected: methods.map(methodName).join("、") + "分别对应问题界定、证据盘点和方案验证，能够把核心张力拆成可执行的研究链。",
      researchPath: "先核验现状与空间底料，再重构问题和利益关系，最后以真实节点的小尺度方案和反例测试收束判断。",
      depth: comparison ? "深度研究与比较" : "空间与服务系统设计",
      stopCriteria: "每个关键判断都有可追溯证据，候选空间有真实坐标和约束条件，方案能说明服务对象、运营责任与一项可观察的验证指标。",
    },
    context: { spatial: context.spatial, classics: context.classics },
    modelUsed: "fallback-local-diagnosis",
    fallbackUsed: true,
  });
}

function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1];
  const source = fenced ?? text;
  const start = source.indexOf("{");
  const end = source.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("诊断模型没有返回 JSON");
  return JSON.parse(source.slice(start, end + 1));
}

function normalizeModelDiagnosis(value: unknown, input: DiagnosisInput, context: ReturnType<typeof contextFor>): PMDiagnosis {
  const candidate = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const rawDirections = Array.isArray(candidate.directions) ? candidate.directions : [];
  if (rawDirections.length < 3 || !candidate.methodDecision || typeof candidate.methodDecision !== "object") {
    return fallbackDiagnosis(input.question, input.places ?? [], input.role ?? "设计研究", context);
  }
  const parsed = pmDiagnosisSchema.safeParse({
    ...candidate,
    question: input.question,
    mountains: input.places ?? [],
    role: input.role ?? "设计研究",
    fastFactOnly: false,
    context,
    modelUsed: input.personal?.model ?? "design-pm-model",
    fallbackUsed: false,
  });
  if (parsed.success) return { ...parsed.data, clarifyQuestion: compactClarify(input.question, input.places ?? [], parsed.data.clarifyQuestion) };
  return fallbackDiagnosis(input.question, input.places ?? [], input.role ?? "设计研究", context);
}

export function diagnosePM(input: DiagnosisInput): Promise<PMDiagnosis>;
export function diagnosePM(question: string, places?: string[], role?: string, personal?: Personal, signal?: AbortSignal): Promise<PMDiagnosis>;
export async function diagnosePM(
  inputOrQuestion: DiagnosisInput | string,
  places: string[] = [],
  role = "设计研究",
  personal?: Personal,
  signal: AbortSignal = new AbortController().signal,
): Promise<PMDiagnosis> {
  const input = typeof inputOrQuestion === "string"
    ? { question: inputOrQuestion, places, role, personal, signal }
    : inputOrQuestion;
  const question = input.question;
  places = input.places ?? [];
  role = input.role ?? "设计研究";
  personal = input.personal;
  signal = input.signal ?? new AbortController().signal;
  const normalizedQuestion = cleanQuestion(question);
  const normalizedPlaces = places.map((item) => item.normalize("NFKC").trim()).filter(Boolean).slice(0, 11);
  const context = contextFor(normalizedPlaces);
  if (isFastFactQuery(normalizedQuestion)) {
    return pmDiagnosisSchema.parse({
      question: normalizedQuestion,
      mountains: normalizedPlaces,
      role,
      fastFactOnly: true,
      userIntent: "回答一个明确的单一事实查询。",
      coreTensionAndAssumptions: "查询范围已收窄到单一事实，不启动设计研究编排。",
      needsClarification: false,
      clarifyQuestion: "",
      directions: fallbackDirections("事实核验", normalizedPlaces),
      methodDecision: {
        methods: ["verify", "survey"],
        whySelected: "来源核验优先，现状盘点用于确认地点、时间和适用范围。",
        researchPath: "先查找直接来源并核对地点与日期，再给出一段带来源的事实回答。",
        depth: "事实核验",
        stopCriteria: "找到一条直接可靠来源，或明确指出无法从现有资料确认。",
      },
      context,
      modelUsed: "fast-fact-gate",
      fallbackUsed: true,
    });
  }
  if (!personal) return fallbackDiagnosis(normalizedQuestion, normalizedPlaces, role, context);
  try {
    const system = `你是湘江2035项目的设计PM总监。请把用户问题转成真实可执行的研究决策。只返回一个合法 JSON 对象，不要 Markdown、注释或额外文字。不要使用空泛的追问，不要把事实和建议混在一起。方向必须彼此差异明显，方法必须从给定方法库中选择 2 到 3 个 ID。clarifyQuestion 是前台第一屏文案，必须极度凝练，总长不超过88个中文字符，保持一到两句。第一句点破带真实山名、地标、人群或流线的核心空间矛盾，最后只提出一个 PM 推荐切口并以“可以吗？”收尾，禁止分类清单、学术套话和多个问题。

JSON 必须严格符合以下结构和类型约束：
{
  "userIntent": "string",
  "coreTensionAndAssumptions": "string",
  "needsClarification": true,
  "clarifyQuestion": "string",
  "directions": [
    { "id": "string", "label": "string", "rationale": "string", "reframedGoal": "string" },
    { "id": "string", "label": "string", "rationale": "string", "reframedGoal": "string" },
    { "id": "string", "label": "string", "rationale": "string", "reframedGoal": "string" }
  ],
  "methodDecision": {
    "methods": ["method-id", "method-id"],
    "whySelected": "string",
    "researchPath": "string",
    "depth": "事实核验" | "深度研究与比较" | "空间与服务系统设计",
    "stopCriteria": "string"
  }
}
其中 directions 必须恰好 3 项，methodDecision.methods 必须是给定方法库中的 2–3 个 ID。`;
    const prompt = JSON.stringify({
      question: normalizedQuestion,
      role,
      mountains: normalizedPlaces,
      spatialSummaries: context.spatial,
      historicalKeywords: context.classics,
      methodCatalog: Object.entries(library).map(([id, method]) => ({ id, name: method.name, group: method.group, why: method.why })),
      required: ["userIntent", "coreTensionAndAssumptions", "needsClarification", "clarifyQuestion", "directions", "methodDecision"],
    });
    const result = await complete({ ...personal, options: { ...personal.options, maxTokens: Math.max(1400, personal.options?.maxTokens ?? 1800), timeout: Math.min(90, personal.options?.timeout ?? 90) } }, system, prompt, signal);
    return normalizeModelDiagnosis(extractJson(result.answer), { question: normalizedQuestion, places: normalizedPlaces, role, personal, signal }, context);
  } catch {
    return fallbackDiagnosis(normalizedQuestion, normalizedPlaces, role, context);
  }
}

export async function diagnose(input: DiagnosisInput): Promise<PMDiagnosis> {
  return diagnosePM(input.question, input.places ?? [], input.role ?? "设计研究", input.personal, input.signal);
}

export const diagnoseQuestion = diagnosePM;
