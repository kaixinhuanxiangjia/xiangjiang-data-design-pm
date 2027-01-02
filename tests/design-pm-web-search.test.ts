import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { classicEvidence, searchClassics, XIANGJIANG_HILLS } from "@/src/design-pm/classics";
import { detectSystemProxy, relevanceScore, webSearch, webSearchQueries } from "@/src/design-pm/web-search";

describe("湘江史料底库", () => {
  it("覆盖地图上的十一座正式山体", () => {
    expect(XIANGJIANG_HILLS).toHaveLength(11);
    const hits = searchClassics("岳麓山 历史文化 爱晚亭", ["岳麓山"]);
    expect(hits.some((hit) => hit.title.includes("岳麓"))).toBe(true);
    expect(classicEvidence("昭山 古渡", ["昭山"])[0].sourceType).toBe("本地史料/知识库");
  });
});

describe("可插拔联网检索", () => {
  const oldProxy = process.env.HTTPS_PROXY;
  beforeEach(() => { delete process.env.HTTPS_PROXY; delete process.env.HTTP_PROXY; });
  afterEach(() => {
    if (oldProxy === undefined) delete process.env.HTTPS_PROXY;
    else process.env.HTTPS_PROXY = oldProxy;
    vi.unstubAllGlobals();
  });
  it("读取环境代理但不把代理地址写进结果", () => {
    process.env.HTTPS_PROXY = "http://127.0.0.1:7897";
    expect(detectSystemProxy()).toBe("http://127.0.0.1:7897");
  });
  it("单个来源失败时仍返回其他来源并去重", async () => {
    const fetcher = vi.fn<typeof fetch>((url) => {
      if (String(url).includes("wikipedia")) return Promise.resolve(Response.json({ query: { search: [{ title: "岳麓山", pageid: 1, snippet: "长沙山水文化" }] } }));
      if (String(url).includes("duckduckgo")) return Promise.reject(new Error("网络不可用"));
      return Promise.reject(new Error("可选搜索源不可用"));
    });
    vi.stubGlobal("fetch", fetcher);
    const hits = await webSearch("岳麓山 历史", new AbortController().signal);
    expect(hits).toHaveLength(1);
    expect(hits[0].sourceType).toBe("联网检索");
    expect(JSON.stringify(hits)).not.toContain("Bearer");
  });
  it("支持专业查询词并解析 Bing 中文网页摘要", async () => {
    const html = `<li class="b_algo"><h2><a href="https://example.com/plan">长沙规划</a></h2><p>岳麓山近期规划公开摘要</p></li>`;
    const fetcher = vi.fn<typeof fetch>((url) => {
      const text = String(url);
      if (text.includes("bing.com/search")) return Promise.resolve(new Response(html, { status: 200 }));
      return Promise.reject(new Error("skip"));
    });
    vi.stubGlobal("fetch", fetcher);
    const hits = await webSearchQueries(["岳麓山 近期规划", "岳麓山 音乐节"], new AbortController().signal, { limit: 4 });
    expect(hits.some((hit) => hit.title === "长沙规划" && hit.url === "https://example.com/plan")).toBe(true);
    expect(fetcher.mock.calls.some(([url]) => String(url).includes(encodeURIComponent("音乐节")))).toBe(true);
  });
  it("解析 Bing 与 Google News RSS，并过滤无关条目", async () => {
    const rss = (title: string, link: string, description: string) => `<rss><channel><item><title>${title}</title><link>${link}</link><description><![CDATA[${description}]]></description></item></channel></rss>`;
    const fetcher = vi.fn<typeof fetch>((url) => {
      const text = String(url);
      if (text.includes("bing.com/news/search")) {
        return Promise.resolve(new Response(rss("岳麓山音乐节交通组织", "https://example.com/bing", "岳麓山周边活动交通与入口组织"), { status: 200 }));
      }
      if (text.includes("news.google.com/rss/search")) {
        return Promise.resolve(new Response(rss("无关天气", "https://example.com/weather", "今日天气预报"), { status: 200 }));
      }
      return Promise.reject(new Error("skip"));
    });
    vi.stubGlobal("fetch", fetcher);
    const hits = await webSearch("岳麓山 音乐节", new AbortController().signal, { limit: 5 });
    expect(hits.some((hit) => hit.title.includes("岳麓山音乐节"))).toBe(true);
    expect(hits.find((hit) => hit.title.includes("岳麓山音乐节"))?.credibility).toBe("非官方/公众号与民间分享");
    expect(hits.some((hit) => hit.title.includes("无关天气"))).toBe(false);
    expect(relevanceScore({ title: "岳麓山音乐节", excerpt: "交通组织" }, ["岳麓山 音乐节"])).toBeGreaterThan(0);
    expect(relevanceScore({ title: "无关天气", excerpt: "气温" }, ["岳麓山 音乐节"])).toBe(0);
  });
  it("要求本地实体或至少两个主题词，拦截擦边论坛首页", () => {
    expect(relevanceScore({ title: "红豆社区——广西人的网上家园", excerpt: "论坛首页" }, ["音乐节 交通"])).toBe(0);
    expect(relevanceScore({ title: "音乐节交通组织", excerpt: "公共文化活动" }, ["音乐节 交通"])).toBeGreaterThan(0);
    expect(relevanceScore({ title: "音乐节活动", excerpt: "论坛讨论" }, ["音乐节 交通"])).toBe(0);
    expect(relevanceScore({ title: "岳麓山活动安排", excerpt: "活动交通待核" }, ["音乐节 交通"])).toBeGreaterThan(0);
  });
  it("在 limit 截断前先丢弃无关 RSS 条目", async () => {
    const rss = `<rss><channel>
      <item><title>红豆社区——广西人的网上家园</title><link>https://example.com/noise</link><description>论坛首页</description></item>
      <item><title>岳麓山音乐节交通组织</title><link>https://example.com/relevant</link><description>岳麓山周边活动交通与入口组织</description></item>
    </channel></rss>`;
    const fetcher = vi.fn<typeof fetch>((url) => String(url).includes("bing.com/news/search")
      ? Promise.resolve(new Response(rss, { status: 200 }))
      : Promise.reject(new Error("skip")));
    vi.stubGlobal("fetch", fetcher);
    const hits = await webSearch("岳麓山 音乐节", new AbortController().signal, { limit: 1 });
    expect(hits).toHaveLength(1);
    expect(hits[0].url).toBe("https://example.com/relevant");
  });
});
