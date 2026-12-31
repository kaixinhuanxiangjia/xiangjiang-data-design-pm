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

type Input = {
  question: string;
  clarification: string;
  includeExamples: boolean;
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
function localData({ question, clarification, includeExamples }: Input) {
  const scope = frame(question, clarification);
  // Respect a replaced site when a single correction overrides the first question.
  const query = scope.goal;
  const selected = identify(query);
  const places = selected.map(([, hill]) => hill.name);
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
  const groups = lookup(plan, { question: query, places, role: "设计研究" })
    .map(({ name, version, hits }) =>
      hits.filter(matches).map((hit) => ({
        ...hit,
        direction: name + " · 公开版 v" + version,
      })),
    );

  const hasLocalHits = groups.some(group => group.length);
  if (includeExamples) {
    for (const example of examples) {
      if (!selected.some(([id]) => id === example.id)) continue;
      groups.push(
        example.sources
          .filter((s) => scope.directions.some((d) => d.name === s.direction))
          .map((s) => ({ ...s, direction: s.direction + " · 示例公开资料" })),
      );
    }
  }

  return { question, clarification, scope, places, groups, matches, hasLocalHits };
}

function assemble({ question, clarification, scope, groups }: ReturnType<typeof localData>): Context {
  // Round-robin keeps the first direction from using up the entire budget.
  const sources: Evidence[] = [];
  const seen = new Set<string>();
  for (let i = 0; groups.some((g) => i < g.length); i++) {
    for (const group of groups) {
      const item = group[i];
      if (!item || sources.length >= 12) continue;
      const excerpt = Array.from(item.excerpt.trim()).slice(0, 600).join("");
      const key = excerpt.normalize("NFKC").replace(/\s+/g, "");
      if (!key || seen.has(key)) continue;
      seen.add(key);
      sources.push({
        id: "E" + (sources.length + 1),
        title: item.title.slice(0, 120),
        url: link(item.url),
        excerpt,
        direction: item.direction,
      });
    }
  }
  return { question, clarification, frame: scope, sources };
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
  const question = [...places, ...directions.map(d => terms[d.id])].join(" ");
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
    }))];
  });
}

export async function prepareContext(input: Input, signal: AbortSignal): Promise<Context> {
  signal.throwIfAborted();
  const local = localData(input);
  if (process.env.PM_TEAM_PUBLIC !== "1" || local.hasLocalHits || !local.places.length || local.places.length > 11)
    return assemble(local);
  try {
    const groups = await searchPublic(local, AbortSignal.any([signal, AbortSignal.timeout(6500)]));
    signal.throwIfAborted();
    if (groups.some(group => group.length))
      return assemble({ ...local, groups: [...groups, ...local.groups] });
    return { ...assemble(local), sourceNote: "团队公开库没有匹配当前山体和方向的资料。本轮只使用本地可用资料。" };
  } catch {
    signal.throwIfAborted();
    return { ...assemble(local), sourceNote: "团队公开库暂时无法访问，本轮仅核对本地资料，可能遗漏团队已发布的材料。" };
  }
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
