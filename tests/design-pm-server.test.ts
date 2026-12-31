import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST } from "@/app/atlas-api/route";
import * as team from "@/src/agent-studio/team";
import { template, type Config } from "@/src/agent-studio/training";
import * as store from "@/src/atlas/store";
import { examples } from "@/src/design-pm/examples";
import { pmContext } from "@/src/design-pm/server";
import type { Context, PMEvent } from "@/src/design-pm/types";

const personal = {
  endpoint: "https://api.deepseek.com", model: "test", key: "local-test-key",
};
const input = { question: "秀峰山社区养老服务站还能唱歌吗？", clarification: "", includeExamples: true };
const action = { action: "design-pm", account: "reader", ...input, personal };
const call = (data: object, signedIn = true) =>
  POST(new Request("http://localhost/atlas-api", {
    method: "POST",
    headers: { host: "localhost", origin: "http://localhost", "Content-Type": "application/json",
      cookie: signedIn ? "test=1" : "" },
    body: JSON.stringify(data),
  }));
async function events(res: Response): Promise<PMEvent[]> {
  expect(res.headers.get("content-type")).toContain("application/x-ndjson");
  const text = await res.text();
  expect(text).not.toContain(personal.key);
  return text.trim().split("\n").map((line) => JSON.parse(line));
}
const service = vi.fn<typeof fetch>();
const answer = (data: object) =>
  Response.json({ choices: [{ message: { content: JSON.stringify(data) } }] });
let library: Record<string, Config["knowledge"]>;

beforeEach(() => {
  library = {};
  vi.stubGlobal("fetch", service.mockReset());
  vi.spyOn(store, "reader").mockImplementation((r) =>
    r.headers.get("cookie") === "test=1" ? { id: "reader", name: "读者" } : undefined,
  );
  vi.spyOn(store, "save").mockImplementation(() => { throw new Error("不应写库"); });
  vi.spyOn(team, "workspace").mockImplementation((a) => {
    const config = { ...template(a), knowledge: library[a[0]] || [] };
    const draft = { ...config, knowledge: [{ title: "私稿", body: "秀峰山养老私稿", url: "" }] };
    return {
      revision: 10, active: 3, runs: [], draft,
      versions: [
        { id: 2, note: "", date: "", config: draft, atlas: true },
        { id: 3, note: "", date: "", config, atlas: a[0] !== "constraints" },
      ],
    };
  });
});

afterEach(() => {
  expect(store.save).not.toHaveBeenCalled();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("改问另一座山时，原题仅保留在记录中，原山材料不参与推演", () => {
  const context=pmContext({question:"岳麓山与湘江如何联系起来？",
    clarification:"改为黑麋峰的音乐节如何帮助村民增收？",includeExamples:true});
  expect(context.question).toContain("岳麓山");
  expect(context.sources.length).toBeGreaterThan(0);
  expect(JSON.stringify(context.sources)).not.toContain("岳麓山");
});

it("游客只查选中的公开资料，排除草稿、旧版和异山，清理重复资料与不安全链接", async () => {
  const hit = { title: "养老站", body: "秀峰山社区养老服务", url: "https://example.com/news" };
  library.feedback = [
    hit, { ...hit, title: "转载" },
    { ...hit, body: "大王山社区养老服务" },
    { ...hit, body: "秀峰山社区照护", url: "javascript:alert(1)" },
  ];
  library.resources = [{ ...hit, body: "秀峰山养老其他方向" }];
  library.constraints = [{ ...hit, body: "秀峰山养老约束未公开" }];
  const res = await call({
    action: "pm-sources", ...input, question: "秀峰山养老服务站有哪些限制？",
    includeExamples: false, sources: [hit], directions: [{ id: "resources" }],
  }, false);
  expect(res.ok).toBe(true);
  const { context }: { context: Context } = await res.json();
  expect(context.sources).toEqual([
    { id: "E1", title: hit.title, url: hit.url, excerpt: hit.body, direction: "反馈 · 公开版 v3" },
    { id: "E2", title: hit.title, url: "", excerpt: "秀峰山社区照护", direction: "反馈 · 公开版 v3" },
  ]);
  expect(service).not.toHaveBeenCalled();
});

it("示例只带入同山、同方向的公开材料，别名也能匹配，不传演示答案", () => {
  for (const { question, clarification, sources, review } of examples) {
    const ctx = pmContext({ question, clarification, includeExamples: true });
    expect(ctx.sources.map((s) => s.url)).toEqual(sources.map((s) => s.url));
    expect(JSON.stringify(ctx)).not.toContain(review.answer);
    expect(pmContext({ question, clarification, includeExamples: false }).sources).toEqual([]);
  }
  const find = (question: string) => pmContext({ ...input, question }).sources;
  expect(find("黑糜峰村秋冬办音乐节，能让村民多挣到钱吗？")).toHaveLength(2);
  expect(find("嶽麓山有哪些文化资源？").map((s) => s.direction))
    .toEqual(["资源 · 示例公开资料", "资源 · 示例公开资料"]);
  expect(find("大王山的养老服务站现状如何？")).toEqual([]);
  expect(find("唱歌课现在还能参加吗？")).toEqual([]);
});

it("多方向轮流取证，限制总数与片段长度并重新编号", () => {
  const question = "如何为岳麓山居民设计步行活动，结合文化记忆和生态保护？";
  const scope = pmContext({ ...input, question });
  for (const d of scope.frame.directions) {
    library[d.id] = Array.from({ length: 5 }, (_, i) => ({
      title: d.name, url: "", body: "岳麓山居民活动" + d.id + i + "文".repeat(800),
    }));
  }
  const { sources } = pmContext({ ...input, question, includeExamples: false });
  expect(sources).toHaveLength(12);
  const published = scope.frame.directions.filter((d) => d.id !== "constraints");
  expect(Array.from(new Set(sources.map((s) => s.direction))))
    .toEqual(published.map((d) => d.name + " · 公开版 v3"));
  sources.forEach((s, i) => {
    expect(s.id).toBe("E" + (i + 1));
    expect(s.excerpt.length).toBeLessThanOrEqual(600);
  });
});

it("模型调用须登录、本人账号、受支持配置，禁止在问题或补充中携带密钥", async () => {
  expect((await call(action, false)).status).toBe(401);
  expect((await call({ ...action, account: "other" })).status).toBe(401);
  for (const override of [
    { personal: undefined },
    { personal: { ...personal, endpoint: "https://example.com" } },
    { question: "问" + personal.key },
    { clarification: "补充" + personal.key },
    { clarification: "字".repeat(481) },
  ]) expect((await call({ ...action, ...override })).status).toBe(400);
  expect(service).not.toHaveBeenCalled();
});

it("空资料事实题只输出上下文和缺口，正常事实题只调用一次模型", async () => {
  const body = { ...action, question: examples[1].question };
  const empty = await events(await call({ ...body, includeExamples: false }));
  expect(empty.map((e) => e.type)).toEqual(["context", "done"]);
  expect(service).not.toHaveBeenCalled();
  service.mockResolvedValueOnce(answer(examples[1].review));
  const valid = await events(await call(body));
  expect(valid.at(-1)).toMatchObject({ type: "done", review: examples[1].review });
  expect(service).toHaveBeenCalledTimes(1);
});

it("任一并行岗位失败时中止其他分支，只输出安全错误并释放占用", async () => {
  const task = { role: "核对", group: "研究", job: "调查", output: "依据", depends: [] };
  let sibling: AbortSignal | null | undefined;
  service
    .mockResolvedValueOnce(answer({ ...examples[0].plan, tasks: [task, { ...task, role: "检验" }] }))
    .mockResolvedValueOnce(answer({ invalid: personal.key }))
    .mockImplementationOnce((_, init) => new Promise((_, reject) => {
      sibling = init?.signal;
      sibling?.addEventListener("abort", () => reject(new Error("中断")), { once: true });
    }));
  const log = await events(await call({ ...action, question: examples[0].question }));
  expect(log.map((e) => e.type)).toEqual(["context", "plan", "start", "start", "error"]);
  expect(log.at(-1)).toMatchObject({ message: expect.stringContaining("结构检查") });
  expect(sibling?.aborted).toBe(true);
  const next = await events(await call({ ...action, question: examples[1].question, includeExamples: false }));
  expect(next.at(-1)?.type).toBe("done");
});

it("取消 NDJSON 流可中止请求，运行时禁止同一账号重复派工", async () => {
  let pending: AbortSignal | null | undefined;
  service.mockImplementationOnce((_, init) => new Promise((_, reject) => {
    pending = init?.signal;
    pending?.addEventListener("abort", () => reject(new Error("取消")), { once: true });
  }));
  const res = await call({ ...action, question: examples[1].question });
  expect((await call(action)).status).toBe(429);
  await res.body!.cancel();
  expect(pending?.aborted).toBe(true);
  await new Promise((r) => setTimeout(r, 0));
  const next = await events(await call({ ...action, question: examples[1].question, includeExamples: false }));
  expect(next.at(-1)?.type).toBe("done");
});
