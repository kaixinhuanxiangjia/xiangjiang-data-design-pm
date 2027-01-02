import { configureSystemProxy, detectSystemProxy } from "../agent-studio/proxy";

export { detectSystemProxy } from "../agent-studio/proxy";

export type WebHit = {
  title: string;
  url: string;
  excerpt: string;
  sourceType: "联网检索";
  credibility?: EvidenceCredibility;
};

export type EvidenceCredibility = "官方/法规/实测" | "历史方志/文献" | "非官方/公众号与民间分享" | "地方传说";

export type WebSearchOptions = {
  /** Additional, domain-specific queries. They are searched independently and merged. */
  queries?: string[];
  /** Per-source result cap after de-duplication. Defaults to 12. */
  limit?: number;
  /** Hard wall-clock budget for all providers. Defaults to seven seconds. */
  timeoutMs?: number;
  /** Add public Chinese community and field-experience query variants. Defaults to true. */
  includeCommunitySources?: boolean;
};

type FetchInit = RequestInit & { dispatcher?: unknown };

async function request(url: string, init: FetchInit, signal: AbortSignal): Promise<Response> {
  configureSystemProxy();
  const proxy = detectSystemProxy();
  if (proxy) {
    try {
      const importer = new Function("return import('undici')") as () => Promise<{ fetch: typeof fetch; ProxyAgent: new (url: string) => unknown }>;
      const undici = await importer();
      return await undici.fetch(url, { ...init, signal, dispatcher: new undici.ProxyAgent(proxy) } as FetchInit);
    } catch {
      // Native fetch is the fallback when undici or the proxy is unavailable.
    }
  }
  return fetch(url, { ...init, signal });
}

async function json(url: string, signal: AbortSignal, init: FetchInit = {}): Promise<unknown> {
  const response = await request(url, { headers: { accept: "application/json", "user-agent": "xiangjiang-data/1.0", ...(init.headers ?? {}) }, redirect: "error", cache: "no-store", ...init }, signal);
  if (!response.ok) throw new Error(`search ${response.status}`);
  const text = await response.text();
  if (text.length > 2 * 1024 * 1024) throw new Error("search response too large");
  return JSON.parse(text);
}

const clean = (value: unknown, max = 1000) => typeof value === "string" ? value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, "$1").replace(/<[^>]+>/g, " ").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&quot;/gi, '"').replace(/&#39;/g, "'").replace(/&#x27;/gi, "'").replace(/&#x([\da-f]+);/gi, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16))).replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number.parseInt(code, 10))).replace(/\s+/g, " ").trim().slice(0, max) : "";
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
    const title = clean(item.title, 120), excerpt = clean(item.snippet, 1000);
    if (!title || !excerpt) return [];
    const url = item.pageid ? `https://zh.wikipedia.org/?curid=${item.pageid}` : `https://zh.wikipedia.org/wiki/${encodeURIComponent(title)}`;
    return [{ title, url, excerpt, sourceType: "联网检索" as const }];
  });
}

async function duck(query: string, signal: AbortSignal): Promise<WebHit[]> {
  const params = new URLSearchParams({ q: query, format: "json", no_html: "1", skip_disambig: "1" });
  const data = await json(`https://api.duckduckgo.com/?${params}`, signal) as { Heading?: string; AbstractText?: string; AbstractURL?: string; RelatedTopics?: unknown[] };
  const hits: WebHit[] = [];
  const heading = clean(data.Heading), abstract = clean(data.AbstractText);
  if (heading && abstract) hits.push({ title: heading.slice(0, 120), url: safeUrl(data.AbstractURL), excerpt: abstract, sourceType: "联网检索" });
  for (const entry of Array.isArray(data.RelatedTopics) ? data.RelatedTopics : []) {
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

/** Tencent Hunyuan's search-enhanced chat endpoint, enabled only when a key exists. */
async function hunyuan(query: string, signal: AbortSignal): Promise<WebHit[]> {
  const key = process.env.HUNYUAN_API_KEY;
  if (!key) return [];
  const endpoint = process.env.HUNYUAN_ENDPOINT || "https://api.hunyuan.cloud.tencent.com/v1/chat/completions";
  const response = await request(endpoint, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${key}` }, body: JSON.stringify({ model: process.env.HUNYUAN_MODEL || "hunyuan-turbos", messages: [{ role: "user", content: query }], enable_enhancement: true, max_tokens: 1200 }), redirect: "error" }, signal);
  if (!response.ok) throw new Error(`Hunyuan ${response.status}`);
  const data = await response.json() as { choices?: { message?: { content?: unknown } }[] };
  const excerpt = clean(data.choices?.[0]?.message?.content, 1000);
  return excerpt ? [{ title: "腾讯混元联网增强摘要", url: "", excerpt, sourceType: "联网检索" }] : [];
}

function bingHits(html: string, news: boolean): WebHit[] {
  const hits: WebHit[] = [];
  // Bing's result markup has changed over time. Keep parsing deliberately small and forgiving.
  const blocks = html.match(/<(?:li|article)[^>]+class=["'][^"']*\b(?:b_algo|news-card|newsitem|t_s)[^"']*["'][\s\S]*?<\/(?:li|article)>/gi) ?? [html];
  for (const block of blocks) {
    const titleMatch = block.match(/<h2[^>]*>\s*<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i) ?? block.match(/<a[^>]+class=["'][^"']*(?:title|tit)[^"']*["'][^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
    if (!titleMatch) continue;
    const url = safeUrl(titleMatch[1]), title = clean(titleMatch[2], 160);
    const snippetMatch = block.match(/<(?:p|div)[^>]+class=["'][^"']*(?:b_caption|snippet|sn_txt|摘要)[^"']*["'][^>]*>([\s\S]*?)<\/(?:p|div)>/i) ?? block.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
    const excerpt = clean(snippetMatch?.[1] ?? title, 1000);
    if (title && excerpt) hits.push({ title, url, excerpt, sourceType: "联网检索" });
  }
  // Search pages sometimes omit result-item classes but still expose h2 links.
  if (!hits.length && !news) {
    for (const match of html.matchAll(/<h2[^>]*>\s*<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>[\s\S]*?<p[^>]*>([\s\S]*?)<\/p>/gi)) {
      const title = clean(match[2], 160), excerpt = clean(match[3], 1000), url = safeUrl(match[1]);
      if (title && excerpt) hits.push({ title, url, excerpt, sourceType: "联网检索" });
    }
  }
  return hits.slice(0, 6);
}

async function bing(query: string, signal: AbortSignal, news = false): Promise<WebHit[]> {
  const params = new URLSearchParams({ q: query, setlang: "zh-Hans", cc: "CN", count: "6" });
  const path = news ? "news/search" : "search";
  const response = await request(`https://www.bing.com/${path}?${params}`, { headers: { accept: "text/html,application/xhtml+xml", "user-agent": "Mozilla/5.0 (compatible; XiangjiangData/1.0)" }, redirect: "error", cache: "no-store" }, signal);
  if (!response.ok) throw new Error(`Bing ${response.status}`);
  const html = await response.text();
  if (html.length > 5 * 1024 * 1024) throw new Error("Bing response too large");
  return bingHits(html, news);
}

function xmlTag(block: string, tag: string) {
  const match = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "i"));
  return clean(match?.[1] ?? "", 1400);
}

export function rssHits(xml: string): WebHit[] {
  const items = xml.match(/<item\b[\s\S]*?<\/item>/gi) ?? [];
  return items.flatMap((item) => {
    const title = xmlTag(item, "title");
    const excerpt = xmlTag(item, "description") || xmlTag(item, "summary");
    const url = safeUrl(xmlTag(item, "link") || xmlTag(item, "guid"));
    return title && excerpt ? [{ title: title.slice(0, 160), url, excerpt: excerpt.slice(0, 1000), sourceType: "联网检索" as const }] : [];
  }).slice(0, 8);
}

async function bingNewsRss(query: string, signal: AbortSignal): Promise<WebHit[]> {
  const params = new URLSearchParams({ q: query, format: "rss", setlang: "zh-Hans", cc: "CN" });
  const response = await request(`https://www.bing.com/news/search?${params}`, { headers: { accept: "application/rss+xml,application/xml,text/xml", "user-agent": "Mozilla/5.0 (compatible; XiangjiangData/1.0)" }, redirect: "error", cache: "no-store" }, signal);
  if (!response.ok) throw new Error(`Bing News RSS ${response.status}`);
  const xml = await response.text();
  if (xml.length > 5 * 1024 * 1024) throw new Error("Bing News RSS response too large");
  return rssHits(xml);
}

async function googleNewsRss(query: string, signal: AbortSignal): Promise<WebHit[]> {
  const params = new URLSearchParams({ q: query, hl: "zh-CN", gl: "CN", ceid: "CN:zh-Hans" });
  const response = await request(`https://news.google.com/rss/search?${params}`, { headers: { accept: "application/rss+xml,application/xml,text/xml", "user-agent": "Mozilla/5.0 (compatible; XiangjiangData/1.0)" }, redirect: "error", cache: "no-store" }, signal);
  if (!response.ok) throw new Error(`Google News RSS ${response.status}`);
  const xml = await response.text();
  if (xml.length > 5 * 1024 * 1024) throw new Error("Google News RSS response too large");
  return rssHits(xml);
}

const stopTerms = new Set(["的", "与", "和", "及", "如何", "哪些", "哪个", "哪一座", "国内外", "近期", "研究", "案例", "相关", "一个"]);
const communitySuffixes = ["公众号", "知乎 体验", "豆瓣 讨论", "户外 游记 攻略"];

function classifyCredibility(title: string, url: string): EvidenceCredibility {
  const text = `${title} ${url}`.normalize("NFKC").toLowerCase();
  if (/(传说|相传|据传|民间故事|神话)/.test(text)) return "地方传说";
  if (/(微信公众号|公众号|知乎|豆瓣|小红书|游记|攻略|徒步|户外|自媒体|论坛|blog|xhs|zhihu|douban)/.test(text)) return "非官方/公众号与民间分享";
  if (/(志|史话|书院史|摩崖|碑刻|古籍|方志|文献|历史)/.test(text)) return "历史方志/文献";
  if (/(\.gov\.cn|gov\.cn|政府|规划|条例|保护规划|实测|测绘|osm|openstreetmap)/.test(text)) return "官方/法规/实测";
  return "非官方/公众号与民间分享";
}

function withCredibility(hit: WebHit): WebHit {
  return { ...hit, credibility: hit.credibility ?? classifyCredibility(hit.title, hit.url) };
}

/**
 * Entities that anchor a result to this project. Generic search engines often
 * return a similarly named forum or product page for a query such as
 * "音乐节 交通". Requiring one of these local entities prevents that noise
 * from entering the evidence pool.
 */
const LOCAL_ENTITY_TERMS = [
  "长沙", "湘江", "岳麓", "岳麓山", "湖大", "湖南大学", "大王山", "湘江欢乐城", "欢乐城", "巴溪洲", "铜官窑",
  "书堂山", "麻潭山", "鹅羊山", "秀峰山", "谷山", "凤凰山", "天马山", "狮峰山", "昭山", "黑麋峰",
  "爱晚亭", "岳麓书院", "朱张渡", "水陆洲", "潇湘",
] as const;

function queryChunks(queries: string[]) {
  const terms = new Set<string>();
  for (const query of queries) {
    for (const chunk of query.normalize("NFKC").toLowerCase().split(/[\s,，、。；;:：/\\|+&?？!！\-—_()（）【】\[\]]+/)) {
      if (chunk.length < 2 || stopTerms.has(chunk)) continue;
      terms.add(chunk);
    }
  }
  return [...terms];
}

function coreTerms(queries: string[]) {
  const terms = new Set(queryChunks(queries));
  // Keep overlapping Chinese pairs for the ranking score. The acceptance
  // gate below uses queryChunks instead, so one long Chinese word cannot
  // satisfy the "two themes" requirement by itself.
  for (const chunk of queryChunks(queries)) {
    if (/^[\u4e00-\u9fff]+$/.test(chunk)) {
      for (let index = 0; index < chunk.length - 1; index++) {
        const pair = chunk.slice(index, index + 2);
        if (!stopTerms.has(pair)) terms.add(pair);
      }
    }
  }
  return [...terms];
}

export function relevanceScore(hit: Pick<WebHit, "title" | "excerpt">, queries: string[]) {
  const text = `${hit.title} ${hit.excerpt}`.normalize("NFKC").toLowerCase();
  const entityMatches = LOCAL_ENTITY_TERMS.filter((term) => text.includes(term)).length;
  const themeMatches = queryChunks(queries).filter((term) => text.includes(term)).length;
  // A local entity is a sufficient anchor. Generic queries need two distinct
  // topic chunks, which removes unrelated forum homepages and product pages.
  if (entityMatches === 0 && themeMatches < 2) return 0;
  const score = coreTerms(queries).reduce((total, term) => total + (text.includes(term) ? (term.length >= 3 ? 2 : 1) : 0), 0);
  return score + entityMatches * 4 + themeMatches;
}

function normaliseQueries(query: string | string[], options: WebSearchOptions): string[] {
  const base = [...(Array.isArray(query) ? query : [query]), ...(options.queries ?? [])];
  const values = options.includeCommunitySources === false
    ? base
    : [...base, ...base.flatMap((value) => communitySuffixes.map((suffix) => `${value} ${suffix}`))];
  return [...new Set(values.map((value) => value.trim().slice(0, 500)).filter(Boolean))].slice(0, 8);
}

/** Search public sources with optional professional query variants. Each provider failure is isolated. */
export async function webSearch(query: string | string[], signal: AbortSignal, limitOrOptions: number | WebSearchOptions = 12, extra: WebSearchOptions = {}): Promise<WebHit[]> {
  const options = typeof limitOrOptions === "number" ? { ...extra, limit: limitOrOptions } : limitOrOptions;
  const queries = normaliseQueries(query, options);
  if (!queries.length) return [];
  const limit = Math.max(1, Math.min(options.limit ?? 12, 50));
  const child = AbortSignal.any([signal, AbortSignal.timeout(Math.max(500, options.timeoutMs ?? 7000))]);
  const jobs = queries.flatMap((q) => [wikipedia(q, child), duck(q, child), bing(q, child), bing(q, child, true), bingNewsRss(q, child), googleNewsRss(q, child), tavily(q, child), bocha(q, child), hunyuan(q, child)]);
  const results = await Promise.allSettled(jobs);
  const seen = new Set<string>(), merged: WebHit[] = [];
  for (const result of results) {
    if (result.status !== "fulfilled") continue;
    for (const hit of result.value) {
      if (relevanceScore(hit, queries) <= 0) continue;
      const key = `${hit.title}|${hit.url}|${hit.excerpt.slice(0, 120)}`.normalize("NFKC").replace(/\s+/g, "");
      if (!key || seen.has(key)) continue;
      seen.add(key);
      merged.push(withCredibility(hit));
      if (merged.length >= limit) return merged;
    }
  }
  return merged;
}

export async function webSearchQueries(queries: string[], signal: AbortSignal, options: Omit<WebSearchOptions, "queries"> = {}): Promise<WebHit[]> {
  return webSearch(queries, signal, options);
}
