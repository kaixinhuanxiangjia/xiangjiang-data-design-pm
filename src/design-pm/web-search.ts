import { configureSystemProxy, detectSystemProxy } from "../agent-studio/proxy";

export { detectSystemProxy } from "../agent-studio/proxy";

export type WebHit = {
  title: string;
  url: string;
  excerpt: string;
  sourceType: "联网检索";
};

type FetchInit = RequestInit & { dispatcher?: unknown };

async function request(url: string, init: FetchInit, signal: AbortSignal): Promise<Response> {
  // Node 24 honours NODE_USE_ENV_PROXY for native fetch. Older runtimes can
  // still use the optional undici dispatcher below.
  configureSystemProxy();
  const proxy = detectSystemProxy();
  if (proxy) {
    // undici is bundled by Next/Node deployments in the production image. The
    // dynamic import keeps local installs without that optional package usable.
    try {
      const importer = new Function("return import('undici')") as () => Promise<{ fetch: typeof fetch; ProxyAgent: new (url: string) => unknown }>;
      const undici = await importer();
      return await undici.fetch(url, { ...init, signal, dispatcher: new undici.ProxyAgent(proxy) } as FetchInit);
    } catch {
      // Native fetch remains a safe fallback when undici is unavailable.
    }
  }
  return fetch(url, { ...init, signal });
}

async function json(url: string, signal: AbortSignal): Promise<unknown> {
  const response = await request(url, { headers: { accept: "application/json", "user-agent": "xiangjiang-data/1.0" }, redirect: "error", cache: "no-store" }, signal);
  if (!response.ok) throw new Error(`search ${response.status}`);
  const text = await response.text();
  if (text.length > 2 * 1024 * 1024) throw new Error("search response too large");
  return JSON.parse(text);
}

const clean = (value: unknown, max = 1000) => typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
const safeUrl = (value: unknown) => {
  if (typeof value !== "string") return "";
  try {
    const url = new URL(value);
    return /^https?:$/.test(url.protocol) && !url.username && !url.password ? url.href : "";
  } catch { return ""; }
};

async function wikipedia(query: string, signal: AbortSignal): Promise<WebHit[]> {
  const params = new URLSearchParams({ action: "query", list: "search", srsearch: query, format: "json", utf8: "1", srlimit: "6" });
  const data = await json(`https://zh.wikipedia.org/w/api.php?${params}`, signal) as { query?: { search?: { title?: string; snippet?: string; pageid?: number }[] } };
  return (data.query?.search ?? []).flatMap((item) => {
    const title = clean(item.title, 120);
    const excerpt = clean(item.snippet?.replace(/<[^>]+>/g, ""), 1000);
    if (!title || !excerpt) return [];
    const url = item.pageid ? `https://zh.wikipedia.org/?curid=${item.pageid}` : `https://zh.wikipedia.org/wiki/${encodeURIComponent(title)}`;
    return [{ title, url, excerpt, sourceType: "联网检索" as const }];
  });
}

async function duck(query: string, signal: AbortSignal): Promise<WebHit[]> {
  const params = new URLSearchParams({ q: query, format: "json", no_html: "1", skip_disambig: "1" });
  const data = await json(`https://api.duckduckgo.com/?${params}`, signal) as { Heading?: string; AbstractText?: string; AbstractURL?: string; RelatedTopics?: unknown[] };
  const hits: WebHit[] = [];
  if (clean(data.Heading) && clean(data.AbstractText)) hits.push({ title: clean(data.Heading, 120), url: safeUrl(data.AbstractURL), excerpt: clean(data.AbstractText, 1000), sourceType: "联网检索" });
  const related = Array.isArray(data.RelatedTopics) ? data.RelatedTopics : [];
  for (const entry of related) {
    if (!entry || typeof entry !== "object" || !("Text" in entry)) continue;
    const item = entry as { Text?: unknown; FirstURL?: unknown };
    const excerpt = clean(item.Text, 1000);
    if (excerpt) hits.push({ title: clean(excerpt.split(" - ")[0], 120), url: safeUrl(item.FirstURL), excerpt, sourceType: "联网检索" });
    if (hits.length >= 6) break;
  }
  return hits;
}

async function tavily(query: string, signal: AbortSignal): Promise<WebHit[]> {
  const key = process.env.TAVILY_API_KEY;
  if (!key) return [];
  const response = await request("https://api.tavily.com/search", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${key}` }, body: JSON.stringify({ query, search_depth: "basic", max_results: 6, include_answer: false }), redirect: "error" }, signal);
  if (!response.ok) throw new Error(`Tavily ${response.status}`);
  const data = await response.json() as { results?: { title?: string; url?: string; content?: string }[] };
  return (data.results ?? []).flatMap((item) => {
    const title = clean(item.title, 120), excerpt = clean(item.content, 1000), url = safeUrl(item.url);
    return title && excerpt ? [{ title, url, excerpt, sourceType: "联网检索" as const }] : [];
  });
}

async function bocha(query: string, signal: AbortSignal): Promise<WebHit[]> {
  const key = process.env.BOCHA_API_KEY;
  if (!key) return [];
  const response = await request("https://api.bochaai.com/v1/web-search", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${key}` }, body: JSON.stringify({ query, freshness: "noLimit", summary: true, count: 6 }), redirect: "error" }, signal);
  if (!response.ok) throw new Error(`Bocha ${response.status}`);
  const data = await response.json() as { data?: { webPages?: { value?: { name?: string; url?: string; snippet?: string }[] } } };
  return (data.data?.webPages?.value ?? []).flatMap((item) => {
    const title = clean(item.name, 120), excerpt = clean(item.snippet, 1000), url = safeUrl(item.url);
    return title && excerpt ? [{ title, url, excerpt, sourceType: "联网检索" as const }] : [];
  });
}

/** Optional Tencent Hunyuan search-enhanced chat endpoint. The key is read
 * only at request time and is never included in a returned evidence record. */
async function hunyuan(query: string, signal: AbortSignal): Promise<WebHit[]> {
  const key = process.env.HUNYUAN_API_KEY;
  if (!key) return [];
  const endpoint = process.env.HUNYUAN_ENDPOINT || "https://api.hunyuan.cloud.tencent.com/v1/chat/completions";
  const response = await request(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: process.env.HUNYUAN_MODEL || "hunyuan-turbos",
      messages: [{ role: "user", content: query }],
      enable_enhancement: true,
      max_tokens: 1200,
    }),
    redirect: "error",
  }, signal);
  if (!response.ok) throw new Error(`Hunyuan ${response.status}`);
  const data = await response.json() as { choices?: { message?: { content?: unknown } }[] };
  const excerpt = clean(data.choices?.[0]?.message?.content, 1000);
  return excerpt ? [{ title: "腾讯混元联网增强摘要", url: "", excerpt, sourceType: "联网检索" }] : [];
}

export async function webSearch(query: string, signal: AbortSignal, limit = 12): Promise<WebHit[]> {
  const q = query.trim().slice(0, 500);
  if (!q) return [];
  const child = AbortSignal.any([signal, AbortSignal.timeout(7000)]);
  const results = await Promise.allSettled([wikipedia(q, child), duck(q, child), tavily(q, child), bocha(q, child), hunyuan(q, child)]);
  const seen = new Set<string>();
  const merged: WebHit[] = [];
  for (const result of results) {
    if (result.status !== "fulfilled") continue;
    for (const hit of result.value) {
      const key = `${hit.title}|${hit.url}|${hit.excerpt.slice(0, 120)}`.normalize("NFKC").replace(/\s+/g, "");
      if (!key || seen.has(key)) continue;
      seen.add(key);
      merged.push(hit);
      if (merged.length >= limit) return merged;
    }
  }
  return merged;
}
