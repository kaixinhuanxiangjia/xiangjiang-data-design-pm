import { z } from "zod";
import { safeError } from "../agent-studio/model-service";
import { ranges } from "../agent-studio/mountains";
import type { Personal } from "../agent-studio/personal";
import { published, lookup } from "../atlas/research";
import { examples } from "./examples";
import { frame } from "./frame";
import { createModel, PMFormatError } from "./model";
import { run } from "./runner";
import type { Context, Evidence, PMEvent } from "./types";
import { classicEvidence } from "./classics";
import { webSearch } from "./web-search";

type Input = {
  question: string;
  clarification: string;
  mountains?: string[];
  includeExamples: boolean;
  /** Enable the new three-source research pass for the interactive app. */
  includeClassics?: boolean;
  webSearch?: boolean;
  teamSearch?: boolean;
};
type SourceHit = {
  title: string;
  url: string;
  excerpt: string;
  direction: string;
  sourceType?: Evidence["sourceType"];
  objects?: { hill: string }[];
};

const hills = {
  ...ranges,
  yuelu: { name: ranges.yuelu.name, names: /岳[麓鹿]山|嶽麓山|麓山景区|岳麓书院|爱晚亭/g },
  // This location is in the research material but has no terrain layer.
  heimifeng: { name: "黑麋峰", names: /黑[麋糜][峰峯]/g },
};

function identify(value: string) {
  const text = value.normalize("NFKC").replace(/\s+/g, "");
  return Object.entries(hills).filter(([, hill]) =>
    [...text.matchAll(hill.names)].some(
      (m) => !/(不是|不看|不要|排除|不是说|不用看|别看)$/.test(text.slice(0, m.index)),
    ),
  );
}

function link(raw: string) {
  const url = raw.length <= 2048 ? URL.parse(raw) : null;
  return url && /^https?:$/.test(url.protocol) && !url.username && !url.password
    ? url.href
    : "";
}

// Both operations reconstruct the context. Neither accepts sources, roles,
// assignments or model-generated content from the browser as evidence.
function localData({ question, clarification, mountains = [], includeExamples,
  includeClassics = false, webSearch: webEnabled = false, teamSearch = false }: Input) {
  const scope = frame(question, clarification);
  // Respect a replaced site when a single correction overrides the first question.
  const query = scope.goal;
  const selected = identify([...mountains, query].join(" "));
  const known = new Set(Object.values(hills).map((hill) => hill.name));
  const selectedMountains = mountains.filter((name) => known.has(name));
  const places = selectedMountains.length ? [...new Set(selectedMountains)] : selected.map(([, hill]) => hill.name);
  const matches = (hit: { title: string; excerpt: string; objects?: { hill: string }[] }) => {
    if (!places.length) return true;
    // A passage naming a different hill must not match a multi-hill title.
    const explicit = identify(hit.excerpt);
    const locations = explicit.length ? explicit : identify(
      [hit.title, ...(hit.objects ?? []).map((o) => o.hill)].join(" "),
    );
    return locations.some(([, hill]) => places.includes(hill.name));
  };
  const plan = published().filter((p) =>
    p.config && scope.directions.some((d) => d.id === p.id),
  );
  const groups: SourceHit[][] = lookup(plan, { question: query, places, role: "设计研究" })
    .map(({ name, version, hits }) =>
      hits.filter(matches).map((hit) => ({
        ...hit,
        direction: name + " · 公开版 v" + version,
        ...(includeClassics || webEnabled || teamSearch ? { sourceType: "团队公开库" as const } : {}),
      })),
    );

  // The curated local classics are always available offline. They are a
  // separate evidence stream so a team index or web search cannot overwrite
  // the source provenance of a quotation lead.
  const localClassics = includeClassics || process.env.PM_CLASSICS === "1"
    ? classicEvidence(query, places).map((item) => ({ ...item, direction: item.direction }))
    : [];
  if (localClassics.length) groups.push(localClassics);

  const hasLocalHits = groups.some(group => group.length);
  if (includeExamples) {
    for (const example of examples) {
      if (!selected.some(([id]) => id === example.id)) continue;
      groups.push(
        example.sources
          .filter((s) => scope.directions.some((d) => d.name === s.direction))
          .map((s) => ({ ...s, direction: s.direction + " · 示例公开资料",
            ...(includeClassics || webEnabled || teamSearch ? { sourceType: "团队公开库" as const } : {}) })),
      );
    }
  }

  return { question, clarification, scope, places, groups, matches, hasLocalHits,
    includeClassics, webSearch: webEnabled, teamSearch,
    enhanced: includeClassics || webEnabled || teamSearch };
}

function assemble({ question, clarification, scope, places, groups, enhanced }: ReturnType<typeof localData>): Context {
  const configured = Number(process.env.PM_EVIDENCE_LIMIT);
  const maxSources = Number.isFinite(configured) && configured > 0
    ? Math.min(24, configured)
    : enhanced ? 24 : 12;
  // Round-robin keeps the first direction from using up the entire budget.
  const sources: Evidence[] = [];
  const seen = new Set<string>();
  for (let i = 0; groups.some((g) => i < g.length); i++) {
    for (const group of groups) {
      const item = group[i];
      if (!item || sources.length >= maxSources) continue;
      const excerpt = Array.from(item.excerpt.trim()).slice(0, enhanced ? 1000 : 600).join("");
      const key = excerpt.normalize("NFKC").replace(/\s+/g, "");
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const sourceType = (item as { sourceType?: Evidence["sourceType"] }).sourceType ??
        (enhanced ? "本地史料/知识库" : undefined);
      sources.push({
        id: "E" + (sources.length + 1),
        title: item.title.slice(0, 120),
        url: link(item.url),
        excerpt,
        direction: item.direction,
        ...(sourceType ? { sourceType } : {}),
      });
    }
  }
  return { question, clarification, frame: scope, sources, places };
}

export function pmContext(input: Input): Context {
  return assemble(localData(input));
}

const teamOrigin = "https://studio-production-801f6975.up.railway.app";
// This is the complete search vocabulary. Audit and gap analysis have no
// independent evidence to retrieve. Never serialize a question or a profile.
const terms: Record<string, string> = {
  constraints: "保护 规划 红线 许可",
  connectivity: "湘江 江岸 步行 入口 交通 渡口",
  resources: "资源 历史 生态 设施",
  business: "业态 活动 商户 经营",
  feedback: "居民 市民 日常 休闲 公园 服务",
  valuation: "收益 成本 收入",
  spatial: "空间 岸线 位置",
};
const publicResults = z.object({
  parts: z.array(z.object({
    id: z.string(),
    version: z.number().int().positive().optional(),
    status: z.string().optional(),
    hits: z.array(z.object({
      title: z.string().trim().min(1), excerpt: z.string(), url: z.string().default(""),
      objects: z.array(z.object({ hill: z.string() })).optional(),
    })).max(10),
  })).max(20),
});

async function readPublic(response: Response, signal: AbortSignal) {
  const reader = response.body?.getReader();
  if (!response.ok || !reader) {
    await reader?.cancel();
    throw new Error("团队资料暂时不可用");
  }
  const chunks: Uint8Array[] = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    signal.throwIfAborted();
    if (done) break;
    length += value.length;
    if (length > 2 * 1024 * 1024) {
      await reader.cancel();
      throw new Error("团队资料响应过大");
    }
    chunks.push(value);
  }
  return publicResults.parse(JSON.parse(Buffer.concat(chunks).toString("utf8"))).parts;
}

async function searchPublic(local: ReturnType<typeof localData>, signal: AbortSignal) {
  const { places, scope, matches } = local;
  const directions = scope.directions.filter(d => terms[d.id]);
  // Keep the user's phrasing in the query. This matters for broad questions
  // such as "哪一座山适合开演唱会？" where no hill name was selected yet.
  const question = local.enhanced
    ? [local.question, local.clarification, ...places, ...directions.map(d => terms[d.id])].join(" ")
    : [...places, ...directions.map(d => terms[d.id])].join(" ");
  const response = await fetch(teamOrigin + "/atlas-api", {
    method: "POST", credentials: "omit", cache: "no-store", redirect: "error",
    headers: { Origin: teamOrigin, "Content-Type": "application/json" },
    body: JSON.stringify({ action: "search", question, role: "设计研究", places }),
    signal,
  });
  const parts = await readPublic(response, signal);
  return directions.flatMap(({ id, name }) => {
    const part = parts.find(p => p.id === id && p.version && (!p.status || p.status === "已命中"));
    if (!part) return [];
    const hits = part.hits.filter(hit => {
      // A comparison can mention the target in passing, e.g. a Gushan
      // transfer note contrasting a direct metro route to Yuelu.
      const main = identify(hit.title.split(/[｜|·：:]/, 1)[0]);
      if (main.length && !main.some(([, hill]) => places.includes(hill.name))) return false;
      if (hit.objects?.length && !hit.objects.some(o => places.includes(o.hill))) return false;
      if (!matches(hit)) return false;
      // The upstream index splits on newlines and also returns bare headings.
      return !/^(?:[^。]{1,60}[｜|·]\s*)?(?:公开来源摘要|来源审核要点|反馈研究建议|资料摘要|核查建议)(?:（[^）]*）)?[：:]?$/.test(hit.excerpt.trim());
    });
    return [hits.map(({ title, url, excerpt }) => ({
      title, url, excerpt, direction: name + " · 团队公开版 v" + part.version,
      sourceType: "团队公开库" as const,
    }))];
  });
}

export async function prepareContext(input: Input, signal: AbortSignal): Promise<Context> {
  signal.throwIfAborted();
  // The UI sends explicit enhancement flags. Calls from older integrations
  // retain their deterministic local behavior until they opt into the new
  // three-source pass.
  const local = localData(input);
  const enhancedTeam = local.teamSearch || (local.enhanced && process.env.PM_TEAM_PUBLIC === "1");
  const legacyTeam = !local.enhanced && process.env.PM_TEAM_PUBLIC === "1" &&
    !!local.places.length && !local.hasLocalHits;
  const teamEnabled = (enhancedTeam || legacyTeam) && local.places.length <= 11;
  const webEnabled = local.webSearch || process.env.PM_WEB_SEARCH === "1" || !!process.env.TAVILY_API_KEY || !!process.env.BOCHA_API_KEY || !!process.env.HUNYUAN_API_KEY;
  if (!teamEnabled && !webEnabled) return assemble(local);

  // Run both remote streams concurrently. A failed optional source is
  // recorded as a note while the other sources still produce a usable report.
  const tasks: Promise<unknown>[] = [];
  if (teamEnabled) tasks.push(searchPublic(local, AbortSignal.any([signal, AbortSignal.timeout(6500)])));
  if (webEnabled) tasks.push(webSearch([local.question, local.clarification, ...local.places].join(" "), signal, 12));
  const results = await Promise.allSettled(tasks);
  signal.throwIfAborted();
  const groups: { title: string; url: string; excerpt: string; direction: string; sourceType?: "联网检索" | "团队公开库" }[][] = [];
  const notes: string[] = [];
  let offset = 0;
  if (teamEnabled) {
    const result = results[offset++];
    if (result?.status === "fulfilled") {
      const found = result.value as ReturnType<typeof searchPublic> extends Promise<infer T> ? T : never;
      groups.push(...found);
      if (!found.some((group) => group.length) && !local.groups.some((group) => group.length)) notes.push("团队公开库没有匹配");
    }
    else notes.push("团队公开库暂时无法访问");
  }
  if (webEnabled) {
    const result = results[offset++];
    if (result?.status === "fulfilled") {
      const hits = result.value as Awaited<ReturnType<typeof webSearch>>;
      groups.push(hits.map((hit) => ({ ...hit, direction: "联网检索" })));
    } else notes.push("联网检索暂时无法访问");
  }
  const context = assemble({ ...local, groups: [...groups, ...local.groups] });
  if (notes.length) context.sourceNote = notes.join("；") + "，仅核对本地资料并合并可用结果。";
  return context;
}

export async function runPM(
  input: Input & { personal: Personal },
  parent: AbortSignal,
  emit: (event: PMEvent) => void,
) {
  const siblings = new AbortController();
  const signal = AbortSignal.any([parent, siblings.signal]);
  try {
    signal.throwIfAborted();
    const ctx = await prepareContext(input, signal);
    const model = createModel(input.personal, signal, tokens => emit({ type: "usage", tokens }));
    await run(ctx, model, signal, emit);
  } catch (e) {
    siblings.abort();
    if (!parent.aborted)
      emit({ type: "error", message: e instanceof PMFormatError ? e.message : safeError(e) });
  }
}
