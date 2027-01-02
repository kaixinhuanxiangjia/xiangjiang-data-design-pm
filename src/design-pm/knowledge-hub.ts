import { existsSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import { classics, searchClassics, type ClassicRecord } from "./classics";
import { webSearch, type EvidenceCredibility, type WebHit } from "./web-search";

export type HubSource = "training.sqlite" | "team-knowledge" | "classics" | "spatial" | "web";
export type HubEvidence = {
  id: string;
  title: string;
  url: string;
  excerpt: string;
  source: HubSource;
  sourceType: string;
  credibility?: EvidenceCredibility;
  hill?: string;
  dimension?: string;
  precision?: string;
  objects?: unknown[];
};
export type KnowledgeHubQuery = {
  mountains?: string[];
  dimensions?: string[];
  terms?: string[];
  question?: string;
  includeWeb?: boolean;
  signal?: AbortSignal;
  limit?: number;
};
export type KnowledgeHubResult = {
  query: KnowledgeHubQuery;
  evidence: HubEvidence[];
  counts: Record<HubSource, number>;
};

type TeamEntry = {
  title?: unknown;
  url?: unknown;
  body?: unknown;
  excerpt?: unknown;
  source?: unknown;
  sourceType?: unknown;
  hill?: unknown;
  hills?: unknown;
  dimension?: unknown;
  agent?: unknown;
  objects?: unknown;
  credibility?: unknown;
};
const safeText = (value: unknown, max = 1200) =>
  typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
const scalarText = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? String(value) : safeText(value);
const safeUrl = (value: unknown) => {
  if (typeof value !== "string" || !value) return "";
  try {
    const url = new URL(value);
    return /^https?:$/.test(url.protocol) && !url.username && !url.password
      ? url.href
      : "";
  } catch {
    return "";
  }
};
const asHills = (value: unknown): string[] => {
  if (Array.isArray(value)) return value.flatMap(asHills);
  const item = safeText(value, 60);
  return item ? [item] : [];
};
const corpus = (item: TeamEntry) =>
  [item.title, item.body, item.excerpt, item.hill, item.hills, item.dimension]
    .flatMap((value) => (Array.isArray(value) ? value : [value]))
    .map((value) => safeText(value, 2000))
    .join(" ");

const dimensionAliases: Record<string, string[]> = {
  constraints: ["constraints", "约束"],
  "约束": ["constraints", "约束"],
  connectivity: ["connectivity", "连接"],
  "连接": ["connectivity", "连接"],
  resources: ["resources", "资源"],
  "资源": ["resources", "资源"],
  business: ["business", "业态"],
  "业态": ["business", "业态"],
  feedback: ["feedback", "反馈"],
  "反馈": ["feedback", "反馈"],
  valuation: ["valuation", "产业估值"],
  "产业估值": ["valuation", "产业估值"],
  audit: ["audit", "来源审核"],
  "来源审核": ["audit", "来源审核"],
  gaps: ["gaps", "缺口分析"],
  "缺口分析": ["gaps", "缺口分析"],
  spatial: ["spatial", "空间可视化"],
  "空间可视化": ["spatial", "空间可视化"],
};

const hillAliases: Record<string, string[]> = {
  "岳麓山": ["岳麓山", "岳麓书院", "爱晚亭", "湖南大学", "东方红广场", "朱张渡", "牌楼口"],
  "大王山": ["大王山", "巴溪洲", "湘江欢乐城", "曾国藩墓", "桐溪寺"],
  "书堂山": ["书堂山", "铜官窑", "欧阳询", "读书台"],
  "天马山": ["天马山", "汉王陵", "长沙王陵"],
  "谷山": ["谷山", "汉王陵", "长沙王陵"],
  "昭山": ["昭山", "山市晴岚", "潇湘八景"],
  "鹅羊山": ["鹅羊山", "鹅羊"],
  "秀峰山": ["秀峰山"],
  "麻潭山": ["麻潭山", "丁字湾"],
  "凤凰山": ["凤凰山"],
  "狮峰山": ["狮峰山"],
};

const normalizeCorpus = (value: string) => value.normalize("NFKC").toLowerCase().replace(/\s+/g, "");
const expandDimension = (value: string) => dimensionAliases[value.normalize("NFKC").toLowerCase()] ?? [value];
const expandHill = (value: string) => hillAliases[value.normalize("NFKC")] ?? [value];
const queryTokens = (value: string) => value.normalize("NFKC").toLowerCase().split(/[\s,，、。；;:：/]+/).filter((term) => term.length > 1);

function dataPath() {
  return process.env.TEAM_KNOWLEDGE_PATH || path.join(process.cwd(), ".data", "team-knowledge.json");
}

/** Read the last successful sync without requiring a network or login. */
export function readTeamKnowledge(file = dataPath()): TeamEntry[] {
  if (!existsSync(file)) return [];
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
    if (Array.isArray(parsed)) return parsed.filter((item): item is TeamEntry => !!item && typeof item === "object");
    if (parsed && typeof parsed === "object" && "entries" in parsed && Array.isArray((parsed as { entries?: unknown }).entries)) {
      return (parsed as { entries: unknown[] }).entries.filter((item): item is TeamEntry => !!item && typeof item === "object");
    }
    if (parsed && typeof parsed === "object" && "agents" in parsed) {
      const agents = (parsed as { agents?: unknown }).agents;
      if (agents && typeof agents === "object") {
        return Object.entries(agents).flatMap(([agent, values]) =>
          Array.isArray(values)
            ? values.filter((item): item is TeamEntry => !!item && typeof item === "object").map((item) => ({ ...item, agent }))
            : [],
        );
      }
    }
  } catch {
    return [];
  }
  return [];
}

function trainingKnowledge(): TeamEntry[] {
  // training.sqlite is deliberately optional. Importing this module in a browser
  // must remain safe, while server-side calls can read the published JSON body.
  const file = process.env.TRAINING_SQLITE_PATH || path.join(process.cwd(), ".data", "agent-studio", "training.sqlite");
  if (!existsSync(file)) return [];
  try {
    const db = new DatabaseSync(file, { readOnly: true });
    const rows = db.prepare("SELECT agent,body FROM workspaces").all() as { agent?: unknown; body?: unknown }[];
    const entries: TeamEntry[] = [];
    for (const row of rows) {
      if (typeof row.body !== "string") continue;
      try {
        const workspace = JSON.parse(row.body) as { active?: unknown; versions?: unknown; draft?: unknown };
        const versions = Array.isArray(workspace.versions) ? workspace.versions : [];
        const active = versions.find((version) => version && typeof version === "object" && (version as { id?: unknown }).id === workspace.active) as { config?: unknown } | undefined;
        const config = active?.config && typeof active.config === "object" ? active.config : workspace.draft;
        const knowledge = config && typeof config === "object" && Array.isArray((config as { knowledge?: unknown }).knowledge)
          ? (config as { knowledge: unknown[] }).knowledge
          : [];
        for (const item of knowledge) {
          if (item && typeof item === "object") entries.push({ ...(item as TeamEntry), agent: safeText(row.agent, 80) });
        }
      } catch {
        // One malformed workspace should not prevent other agents from syncing.
      }
    }
    db.close();
    return entries;
  } catch {
    return [];
  }
}

/** Return a relevance score. Zero means the entry is outside the requested scope. */
export function matchEntry(item: TeamEntry, mountains: string[], dimensions: string[], query: string) {
  const text = normalizeCorpus(corpus(item));
  if (!text) return 0;
  let score = 0;
  if (mountains.length) {
    const hillTokens = mountains.flatMap(expandHill).map(normalizeCorpus);
    const matches = hillTokens.filter((token) => text.includes(token));
    if (!matches.length) return 0;
    score += Math.max(...matches.map((token) => token.length >= 4 ? 10 : 6));
  }
  if (dimensions.length) {
    const dimensionTokens = dimensions.flatMap(expandDimension).map(normalizeCorpus);
    const matches = dimensionTokens.filter((token) => text.includes(token));
    if (matches.length) score += 6 + Math.min(4, matches.length);
  }
  const terms = queryTokens(query).map(normalizeCorpus);
  for (const term of terms) if (term && text.includes(term)) score += 3 + Math.min(3, term.length / 4);
  if (!score && !mountains.length && !dimensions.length && !terms.length) return 1;
  return score;
}

function toEvidence(item: TeamEntry, index: number, source: HubSource): HubEvidence | undefined {
  const title = safeText(item.title) || "团队知识条目";
  const excerpt = safeText(item.excerpt) || safeText(item.body);
  if (!excerpt) return undefined;
  const hills = asHills(item.hills ?? item.hill);
  return {
    id: `${source}-${index + 1}`,
    title,
    url: safeUrl(item.url),
    excerpt,
    source,
    sourceType: safeText(item.sourceType) || safeText(item.source) || (source === "training.sqlite" ? "本地训练库" : "团队知识库"),
    credibility: source === "classics"
      ? (/(传说|相传|据传)/.test(`${title} ${excerpt}`) ? "地方传说" : "历史方志/文献")
      : source === "spatial"
        ? "官方/法规/实测"
        : item.credibility === "官方/法规/实测" || item.credibility === "历史方志/文献" || item.credibility === "非官方/公众号与民间分享" || item.credibility === "地方传说"
          ? item.credibility
          : "非官方/公众号与民间分享",
    hill: hills[0],
    dimension: safeText(item.dimension) || safeText(item.agent),
    objects: Array.isArray(item.objects) ? item.objects.slice(0, 12) : undefined,
  };
}

function classicEvidence(items: ClassicRecord[]): HubEvidence[] {
  return items.map((item, index) => ({
    id: `classics-${index + 1}`,
    title: item.title,
    url: safeUrl(item.url),
    excerpt: item.excerpt,
    source: "classics" as const,
    sourceType: item.sourceType || "本地史料/知识库",
    credibility: /(传说|相传|据传)/.test(`${item.title} ${item.excerpt}`) ? "地方传说" : "历史方志/文献",
    hill: item.hills[0],
  }));
}

function spatialEvidence(items: unknown[]): HubEvidence[] {
  return items.flatMap((value, index) => {
    if (!value || typeof value !== "object") return [];
    const item = value as Record<string, unknown>;
    const hill = safeText(item.hill || item.mountain, 60);
    const name = safeText(item.name, 100) || (hill ? `${hill}空间剖面` : "真实空间剖面");
    if (!hill) return [];
    const terrain = item.terrain && typeof item.terrain === "object" ? item.terrain as Record<string, unknown> : undefined;
    const center = Array.isArray(item.center) ? item.center.join(", ") : "";
    const description = safeText(item.description) || [
      center ? `中心坐标 [${center}]` : "",
      terrain ? `高程 ${scalarText(terrain.elevationMinMeters)}–${scalarText(terrain.elevationMaxMeters)} m` : "",
      Array.isArray(item.transitStops) ? `${item.transitStops.length} 个站点` : "",
      Array.isArray(item.anchors) ? `${item.anchors.length} 个候选锚点` : "",
    ].filter(Boolean).join("；") || "真实空间数据中的山体剖面";
    return [{
      id: `spatial-${index + 1}`,
      title: name,
      url: safeUrl(item.source || (Array.isArray(item.sources) ? item.sources[0] : "")),
      excerpt: description,
      source: "spatial" as const,
      sourceType: "真实空间数据",
      credibility: "官方/法规/实测",
      hill,
      precision: safeText(item.precision),
      objects: [item],
    }];
  });
}

/**
 * Merge all evidence layers used by the design PM. The default is offline and
 * deterministic. Set includeWeb to true only when the caller explicitly wants
 * current web search results.
 */
export async function queryKnowledgeHub(input: KnowledgeHubQuery = {}): Promise<KnowledgeHubResult> {
  const mountains = (input.mountains ?? []).map((item) => item.trim()).filter(Boolean);
  const dimensions = (input.dimensions ?? []).map((item) => item.trim()).filter(Boolean);
  const question = [input.question, ...(input.terms ?? [])].filter(Boolean).join(" ").trim();
  const limit = Math.max(1, Math.min(input.limit ?? 50, 200));
  const evidence: HubEvidence[] = [];
  const team = readTeamKnowledge();
  const training = trainingKnowledge();
  [...team.map((item) => ({ item, source: "team-knowledge" as const })), ...training.map((item) => ({ item, source: "training.sqlite" as const }))]
    .map((entry, index) => ({ ...entry, index, score: matchEntry(entry.item, mountains, dimensions, question) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .flatMap(({ item, source }, index) => [toEvidence(item, index, source)])
    .forEach((item) => item && evidence.push(item));
  if (question || mountains.length || dimensions.length) {
    classicEvidence(searchClassics(question, mountains, Math.min(limit, 20))).forEach((item) => evidence.push(item));
  } else {
    classicEvidence(classics.slice(0, Math.min(limit, 20))).forEach((item) => evidence.push(item));
  }
  if (mountains.length) {
    try {
      const spatialModule = (await import("./spatial-tool")) as {
        queryMountainSpatialProfile?: (names: string[]) => unknown;
      };
      const profile = spatialModule.queryMountainSpatialProfile?.(mountains);
      const profiles = profile && typeof profile === "object" && "mountains" in profile
        ? (profile as { mountains?: unknown[] }).mountains ?? []
        : Array.isArray(profile) ? profile : profile ? [profile] : [];
      spatialEvidence(profiles).forEach((item) => evidence.push(item));
    } catch {
      // Spatial tool is optional during migration. The hub still returns
      // traceable local and historical evidence.
    }
  }
  if (input.includeWeb && question) {
    const webQuery = input.terms?.length ? [question, ...input.terms] : question;
    const web = await webSearch(webQuery, input.signal ?? AbortSignal.timeout(7000), Math.min(limit, 12));
    web.forEach((item: WebHit, index) => evidence.push({
      id: `web-${index + 1}`,
      title: item.title,
      url: item.url,
      excerpt: item.excerpt,
      source: "web",
      sourceType: item.sourceType || "联网检索",
      credibility: item.credibility,
    }));
  }
  const unique = new Map<string, HubEvidence>();
  evidence.forEach((item) => {
    const key = `${item.title}|${item.url}|${item.excerpt.slice(0, 120)}`.normalize("NFKC").replace(/\s+/g, "");
    if (key && !unique.has(key)) unique.set(key, item);
  });
  const all = Array.from(unique.values());
  // Keep the layers requested by the caller visible even when a synced team
  // corpus is large. Otherwise the first N team rows could hide the spatial
  // profile or explicitly requested web evidence entirely.
  const selected: HubEvidence[] = [];
  const pinnedSources = [
    ...(mountains.length ? ["spatial" as const] : []),
    ...((question || mountains.length || dimensions.length) ? ["classics" as const] : []),
    ...(input.includeWeb ? ["web" as const] : []),
  ];
  for (const source of pinnedSources) {
    const item = all.find((candidate) => candidate.source === source);
    if (item && selected.length < limit) selected.push(item);
  }
  for (const item of all) {
    if (selected.length >= limit) break;
    if (!selected.includes(item)) selected.push(item);
  }
  const counts: Record<HubSource, number> = {
    "training.sqlite": 0,
    "team-knowledge": 0,
    classics: 0,
    spatial: 0,
    web: 0,
  };
  selected.forEach((item) => { counts[item.source] += 1; });
  return { query: input, evidence: selected, counts };
}

export const knowledgeHub = queryKnowledgeHub;
