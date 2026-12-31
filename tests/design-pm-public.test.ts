import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { published, lookup } from "@/src/atlas/research";
import { examples } from "@/src/design-pm/examples";
import { pmContext, prepareContext, runPM } from "@/src/design-pm/server";
import type { PMEvent } from "@/src/design-pm/types";

vi.mock("@/src/atlas/research", () => ({ published: vi.fn(), lookup: vi.fn() }));

const origin = "https://studio-production-801f6975.up.railway.app";
const service = vi.fn<typeof fetch>();
const input = {
  question: "面向 2035 年，如何重新建立岳麓山与湘江之间的空间联系，使其更好地服务于长沙市民的日常生活？",
  clarification: "", includeExamples: false,
};
const profile = { endpoint: "https://api.deepseek.com", model: "test", key: "local-test-key" };
const signal = new AbortController().signal;
const hit = {
  title: "岳麓山交通导览｜地铁站与东、南门对应关系",
  excerpt: "湖南大学站对应南门，溁湾镇站对应东门。全程无障碍情况尚未核实。",
  url: "https://example.org/guide",
};
const connectivity = { id: "connectivity", name: "连接", version: 2, status: "已命中", hits: [hit] };

beforeEach(() => {
  vi.stubEnv("PM_TEAM_PUBLIC", "1");
  vi.stubGlobal("fetch", service.mockReset());
  vi.mocked(published).mockReturnValue([]);
  vi.mocked(lookup).mockReturnValue([]);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("只用白名单山名和固定方向词检索一次，剔除异山、标题行和重复转述", async () => {
  service.mockResolvedValueOnce(Response.json({ parts: [
    { ...connectivity, hits: [
      hit, { ...hit, excerpt: "  " + hit.excerpt + " " },
      { ...hit, title: "谷山与黑麋峰对外接驳｜比较", excerpt: "与岳麓山相比，黑麋峰公交较少。" },
      { ...hit, title: "岳麓山与天马山", excerpt: "天马山公交线路。" },
      { ...hit, title: "岳麓山周边", excerpt: "岳麓山周边的路段。", objects: [{ hill: "凤凰山" }] },
      { ...hit, title: "湘江山体视线与生态连接", excerpt: "岳麓山可见橘子洲，具体视线遮挡待核实。" },
    ] },
    { id: "feedback", version: 8, status: "已命中", hits: [
      { ...hit, excerpt: "岳麓山｜公开来源摘要（转述）" },
      { ...hit, excerpt: "反馈研究建议（非新增访谈数据）" },
      { ...hit, excerpt: "岳麓山人车混行反馈。" + "文".repeat(720), url: "javascript:bad" },
    ] },
    { id: "audit", version: 10, status: "已命中", hits: [{ ...hit, excerpt: "审核流程" }] },
    { ...connectivity, id: "business", hits: [{ ...hit, excerpt: "岳麓山店铺" }] },
  ] }));
  const privateInput = { ...input, clarification: "仅供组内核对", account: "reader", personal: profile };
  const ctx = await prepareContext(privateInput, signal);
  expect(service).toHaveBeenCalledTimes(1);
  const [url, init] = service.mock.calls[0];
  expect(url).toBe(origin + "/atlas-api");
  expect(init).toMatchObject({
    method: "POST", credentials: "omit", redirect: "error", cache: "no-store",
  });
  expect(init?.headers).toEqual({ Origin: origin, "Content-Type": "application/json" });
  expect(JSON.parse(String(init?.body))).toEqual({
    action: "search", question: "岳麓山 湘江 江岸 步行 入口 交通 渡口 居民 市民 日常 休闲 公园 服务",
    places: ["岳麓山"], role: "设计研究",
  });
  expect(JSON.stringify(ctx)).not.toContain(profile.key);
  expect(ctx.sources.map(s => [s.id, s.direction])).toEqual([
    ["E1", "连接 · 团队公开版 v2"], ["E2", "反馈 · 团队公开版 v8"], ["E3", "连接 · 团队公开版 v2"],
  ]);
  expect(ctx.sources[0]).toMatchObject(hit);
  expect(ctx.sources[1].excerpt).toHaveLength(600);
  expect(ctx.sources[1].url).toBe("");
});

it("缺少启用开关、明确山名或本地已命中时不向外查询", async () => {
  vi.stubEnv("PM_TEAM_PUBLIC", "true");
  expect(await prepareContext(input, signal)).toEqual(pmContext(input));
  vi.stubEnv("PM_TEAM_PUBLIC", "1");
  await prepareContext({ ...input, question: "社区的周末活动有哪些？" }, signal);
  vi.mocked(lookup).mockReturnValue([connectivity]);
  const local = await prepareContext(input, signal);
  expect(local.sources[0].direction).toBe("连接 · 公开版 v2");
  expect(service).not.toHaveBeenCalled();
});

it("明确勾选才混入同山示例，未发布和无版本资料不作为证据", async () => {
  const result = () => Response.json({ parts: [
    { ...connectivity, status: "未对外发布" }, { ...connectivity, version: undefined },
  ] });
  service.mockResolvedValueOnce(result()).mockResolvedValueOnce(result());
  const ctx = await prepareContext(input, signal);
  expect(ctx.sources).toEqual([]);
  expect(ctx.sourceNote).toContain("没有匹配");
  const withExamples = { ...input, includeExamples: true };
  const fallback = await prepareContext(withExamples, signal);
  expect(fallback.sources).toEqual(pmContext(withExamples).sources);
  expect(fallback.sources.length).toBeGreaterThan(0);
});

it.each(["HTTP", "malformed", "limit", "timeout"])("团队请求异常 %s 时单次退回本地，并保留缺口", async kind => {
  if (kind === "HTTP") service.mockResolvedValueOnce(new Response("private", { status: 502 }));
  if (kind === "malformed") service.mockResolvedValueOnce(Response.json({ parts: "invalid" }));
  if (kind === "limit") service.mockResolvedValueOnce(new Response("x".repeat(2 * 1024 * 1024 + 1)));
  if (kind === "timeout") service.mockRejectedValueOnce(new DOMException("private", "TimeoutError"));
  const request = { ...input, includeExamples: true };
  const ctx = await prepareContext(request, signal);
  expect(ctx.sourceNote).toContain("仅核对本地资料");
  expect(ctx.sourceNote).not.toContain("private");
  expect(ctx.sources).toEqual(pmContext(request).sources);
  expect(service).toHaveBeenCalledTimes(1);
});

it("主动取消时放弃检索，禁止回退后继续调用模型", async () => {
  const controller = new AbortController();
  service.mockImplementationOnce((_, init) => new Promise((_, reject) => {
    init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
  }));
  const emit = vi.fn();
  const pending = runPM({ ...input, personal: profile }, controller.signal, emit);
  controller.abort();
  await pending;
  expect(service.mock.calls[0][1]?.signal?.aborted).toBe(true);
  expect(service).toHaveBeenCalledTimes(1);
  expect(emit).not.toHaveBeenCalled();
});

it("模型使用团队命中的同山材料，流中报告用量增量", async () => {
  const ex = examples.find(e => e.id === "xiufeng")!;
  const part = { id: "feedback", version: 8, hits: ex.sources };
  service.mockResolvedValueOnce(Response.json({ parts: [part] }));
  service.mockResolvedValueOnce(Response.json({
    choices: [{ message: { content: JSON.stringify(ex.review) } }], usage: { total_tokens: 321 },
  }));
  const events: PMEvent[] = [];
  await runPM({ ...input, question: ex.question, personal: profile }, signal, e => events.push(e));
  expect(events.map(e => e.type)).toEqual(["context", "usage", "done"]);
  expect(events[1]).toEqual({ type: "usage", tokens: 321 });
  expect(service.mock.calls[1][1]?.body).toContain(ex.sources[0].excerpt);
  expect(JSON.stringify(events)).not.toContain(profile.key);
});
