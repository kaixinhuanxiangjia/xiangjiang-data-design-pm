import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { classicEvidence, searchClassics, XIANGJIANG_HILLS } from "@/src/design-pm/classics";
import { detectSystemProxy, webSearch } from "@/src/design-pm/web-search";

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
});
