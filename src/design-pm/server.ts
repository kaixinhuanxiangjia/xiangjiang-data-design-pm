import { safeError } from "../agent-studio/model-service";
import { ranges } from "../agent-studio/mountains";
import type { Personal } from "../agent-studio/personal";
import type { Hit } from "../agent-studio/training";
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
export function pmContext({ question, clarification, includeExamples }: Input): Context {
  const scope = frame(question, clarification);
  const query = [question, clarification].join(" ");
  const selected = identify(query);
  const places = selected.map(([, hill]) => hill.name);
  const matches = (hit: Hit) => {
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

export async function runPM(
  input: Input & { personal: Personal },
  parent: AbortSignal,
  emit: (event: PMEvent) => void,
) {
  const siblings = new AbortController();
  const signal = AbortSignal.any([parent, siblings.signal]);
  try {
    signal.throwIfAborted();
    await run(pmContext(input), createModel(input.personal, signal), signal, emit);
  } catch (e) {
    siblings.abort();
    if (!parent.aborted)
      emit({ type: "error", message: e instanceof PMFormatError ? e.message : safeError(e) });
  }
}
