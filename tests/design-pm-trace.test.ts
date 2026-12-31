import { expect, it } from "vitest";
import { examples } from "@/src/design-pm/examples";
import { frame } from "@/src/design-pm/frame";
import { demo, run } from "@/src/design-pm/runner";
import { advance, begin, markdown, receive, short } from "@/src/design-pm/trace";
import type { Context, Example, PMEvent } from "@/src/design-pm/types";

const { heimifeng, xiufeng } = Object.fromEntries(examples.map(x => [x.id, x]));
function context({ question, clarification, sources }: Example): Context {
  return { question, clarification, sources, frame: frame(question, clarification) };
}

async function read(response: Response) {
  const events: PMEvent[] = [];
  await receive(response, e => events.push(e));
  return events;
}

it("decodes Chinese characters split across bytes, blank lines and a final event without LF", async () => {
  const events: PMEvent[] = [
    { type: "paper", index: 0, paper: { text: "湘江\n山水", cites: ["E1"] } },
    { type: "done", review: xiufeng.review },
  ];
  const bytes = new TextEncoder().encode(events.map(e => JSON.stringify(e)).join("\r\n \n"));
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (let i = 0; i < bytes.length; i++) controller.enqueue(bytes.subarray(i, i + 1));
      controller.close();
    },
  });
  expect(await read(new Response(body))).toEqual(events);
});

it.each([
  { type: "done", review: xiufeng.review },
  { type: "error", message: "上游服务中断" },
])("stops immediately on $type, ignoring later data in the same chunk", async terminal => {
  const body = '{"type":"reviewing"}\n' + JSON.stringify(terminal) + "\nbroken\n";
  expect(await read(new Response(body))).toEqual([{ type: "reviewing" }, terminal]);
});

it("rejects an empty, unfinished or malformed stream and preserves events already received", async () => {
  await expect(read(new Response(null))).rejects.toThrow("缺少响应内容");
  const events: PMEvent[] = [];
  const pending = receive(new Response('{"type":"reviewing"}\n'), e => events.push(e));
  await expect(pending).rejects.toThrow("响应提前结束");
  expect(events).toEqual([{ type: "reviewing" }]);
  await expect(read(new Response('{"type":"done","review":'))).rejects.toThrow("调度记录不完整");
});

it("reports HTTP errors once, using a safe fallback for non-JSON responses", async () => {
  const denied = Response.json({ error: "请先登录" }, { status: 401 });
  expect(await read(denied)).toEqual([{ type: "error", message: "请先登录" }]);
  const unavailable = new Response("<html>Bad Gateway</html>", { status: 502 });
  expect(await read(unavailable)).toEqual([{ type: "error", message: "请求被拒绝，请检查登录与配置。" }]);
  const nested = Response.json({ error: { message: "bad gateway" } }, { status: 502 });
  expect(await read(nested)).toEqual(await read(new Response(null, { status: 502 })));
});

it("preserves the original PM question while exporting its revision and each reported usage increment", async () => {
  const ctx = context(heimifeng);
  const reframe = "怎样比较 [本村] 家庭新增收入？";
  const plan = advance(begin(ctx), { type: "plan", plan: heimifeng.plan });
  const events: PMEvent[] = [
    { type: "usage", tokens: 144 },
    { type: "dispatch", ...heimifeng.extra!, reframe },
    { type: "usage", tokens: 62 },
    { type: "done", review: heimifeng.review },
  ];
  const body = new Response(events.map(e => JSON.stringify(e)).join("\n"));
  const completed = (await read(body)).reduce(advance, plan);
  expect(plan.plan?.question).toBe(heimifeng.plan.question);
  expect(completed.plan?.question).toBe(reframe);
  expect(completed.extra).toMatchObject({ originalQuestion: heimifeng.plan.question, reframe });
  expect(completed.tokens).toBe(206);
  const text = markdown(completed, "模拟模型");
  expect(text).toContain("原研究问题　" + heimifeng.plan.question);
  expect(text).toContain("重构后的问题　怎样比较 \\[本村\\] 家庭新增收入？");
  expect(text).toContain("206 tokens");
  expect(advance(completed, { type: "context", context: ctx }).tokens).toBeUndefined();
});

it("keeps completed work when a parallel task fails and resets it for the next question", () => {
  const initial = begin(context(heimifeng));
  expect(() => advance(initial, { type: "dispatch", ...heimifeng.extra! })).toThrow("缺少原始计划");
  let state = advance(initial, { type: "plan", plan: heimifeng.plan });
  for (const index of [0, 1]) state = advance(state, { type: "start", index });
  const partial = advance(state, { type: "paper", index: 1, paper: heimifeng.papers[1] });
  expect(state.running).toEqual([0, 1]);
  expect(partial.running).toEqual([0]);
  const stopped = advance(partial, { type: "error", message: "任务中断" });
  expect(stopped).toMatchObject({ running: [], reviewing: false, error: "任务中断" });
  const text = markdown(stopped, "案例演示");
  expect(text).toContain(heimifeng.papers[1].text);
  expect(text).toContain("本轮已停止　任务中断");
  expect(text).not.toContain("## PM 判断");
  const next = context(xiufeng);
  expect(advance(stopped, { type: "context", context: next })).toEqual(begin(next));
});

it("exports the PM decision before the extra task, its dependencies, results and source URLs", async () => {
  const ctx = context(heimifeng);
  expect(short(ctx)).toBe(false);
  const { plan, papers, review, extra } = heimifeng;
  const { reason, decision, task, paper } = extra!;
  const { signal } = new AbortController();
  let state = begin(ctx);
  await run(ctx, demo(heimifeng, signal, 0), signal, e => {
    const previous = state;
    state = advance(state, e);
    if (e.type === "dispatch") {
      expect(previous.reviewing).toBe(true);
      expect(previous.plan?.tasks).toHaveLength(2);
      expect(state.reviewing).toBe(false);
      expect(state.plan?.tasks).toEqual([...plan.tasks, task]);
    }
  });
  expect(state.running).toEqual([]);
  const text = markdown(state, "案例演示");
  const ordered = [
    ctx.question, ctx.clarification, plan.question, plan.method, plan.stop,
    papers[0].text, papers[1].text, "## PM 复审与补派", reason, decision,
    "### 3. " + task.role, "接收　" + plan.tasks.map(t => t.role).join("、"),
    paper.text, "依据　E1、E2", "## PM 判断", review.decision, review.answer,
    review.sections[0].text, "### 仍待核实", review.gaps[0], "## 本轮资料",
    ...ctx.sources.flatMap(s => [s.title, s.excerpt, "<" + s.url + ">"]),
  ];
  let last = -1;
  for (const part of ordered) {
    const pos = text.indexOf(part, last + 1);
    expect(pos, part).toBeGreaterThan(last);
    last = pos;
  }
});

it("exports an unanswered status check without inventing citations or tasks", async () => {
  const ctx = { ...context(xiufeng), sources: [] };
  expect(short(ctx)).toBe(true);
  const { signal } = new AbortController();
  let state = begin(ctx);
  await run(ctx, demo(xiufeng, signal, 0), signal, e => { state = advance(state, e); });
  const text = markdown(state, "案例演示");
  expect(text).toContain(ctx.frame.goal);
  expect(text).toContain("未引用外部资料");
  expect(text).toContain("未取得可核对资料。");
  expect(text).not.toMatch(/补充条件|复审与补派|独立开展/);
});

it("escapes Markdown and HTML and limits source links to bounded HTTP(S) autolinks", () => {
  const ctx = context(xiufeng);
  ctx.question = "# [站点](file:///tmp) & <script>";
  ctx.sources = ["javascript:alert(1)", "data:text/html,blocked", "https://example.org/x>\r\n<img>"]
    .map((url, i) => ({ ...ctx.sources[0], id: "E" + (i + 1), url, title: "**来源**", excerpt: "![图](url)" }));
  const review = { ...xiufeng.review, answer: "<img> | ~结论~" };
  const text = markdown({ ...begin(ctx), review }, "案例演示");
  expect(text).toContain("\\# \\[站点\\](file:///tmp) &amp; &lt;script&gt;");
  expect(text).toContain("\\*\\*来源\\*\\*");
  expect(text).toContain("\\!\\[图\\](url)");
  expect(text).toContain("&lt;img&gt; \\| \\~结论\\~");
  expect(text).not.toMatch(/javascript:|data:text|<img>|<script>/);
  expect(text).toContain("<https://example.org/x%3E%0D%0A%3Cimg%3E>");
});
