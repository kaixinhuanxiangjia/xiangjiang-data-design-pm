import { afterEach, expect, it, vi } from "vitest";
import { complete } from "@/src/agent-studio/model-service";
import { createModel, PMFormatError } from "@/src/design-pm/model";
import { library } from "@/src/design-pm/methods";
import { run } from "@/src/design-pm/runner";
import type { Context, Plan, Review, Task } from "@/src/design-pm/types";

vi.mock("@/src/agent-studio/model-service", () => ({ complete: vi.fn() }));
const call = vi.mocked(complete);
const context: Context = {
  question: "岳麓山与湘江怎样联系起来？",
  clarification: "以常住居民的使用体验为主",
  frame: {
    level: "设计",
    intent: "评估体验",
    assumption: "两地联系较弱，尚待核实",
    choices: [],
    goal: "比较两种体验",
    methods: [{ name: "旅程图", why: "辨认实际阻碍" }],
    stop: "比较完成且标注缺口",
    directions: [],
  },
  sources: [
    { id: "E1", title: "旧志转引", excerpt: "古人登山望江。", direction: "资源", url: "" },
  ],
};
const first: Task = {
  group: "研究", role: "历史辨析", job: "区分历史视线与现状", output: "历史线索", depends: [],
};
const second: Task = {
  group: "设计", role: "路线推演", job: "设计可逆体验", output: "路线原型", depends: [0],
};
const plan: Plan = {
  question: "如何重读山江联系？", strategy: "从线索到小样", method: "旅程图",
  why: "辨认实际阻碍", stop: "形成体验小样", tasks: [first, second],
};
const paper = { text: "古人登山望江 [E1]，不能推断当前视线。", cites: ["E1"] };
const other = { text: "假设可达，先展示线上对照图。", cites: [] };
const review: Review = {
  title: "山江对照", decision: "暂不承诺可达", answer: "以图代路",
  sections: [{ name: "样稿", text: "古人登山望江 [E1]。今天的视线还在吗？" }],
  gaps: ["缺现状依据"], cites: ["E1"],
};
const dispatch = { ...first, depends: [0], reason: "考证出处时段" };
const signal = new AbortController().signal;
const settings = { endpoint: "https://api.deepseek.com", key: "test-secret", model: "test" };
const model = createModel(settings, signal);
function reply(data: unknown) {
  call.mockResolvedValueOnce({ answer: typeof data === "string" ? data : JSON.stringify(data), tokens: 0 });
}
afterEach(() => { call.mockReset(); });

it("executes a PM plan, hands off the selected work and integrates a revision", async () => {
  reply("```json\n" + JSON.stringify(plan) + "\n```");
  const actual = await model.plan(context);
  expect(actual).toEqual(plan);
  reply(paper);
  const firstPaper = await model.work(context, actual, 0, []);
  reply(other);
  const results = [{ role: first.role, paper: firstPaper }];
  const downstream = await model.work(context, actual, 1, results);
  expect(JSON.parse(call.mock.calls[2][2])).toMatchObject({ assignment: second, results });
  reply({ ...review, dispatch });
  const verdict = await model.review(context, plan, [firstPaper, downstream], 0);
  expect(verdict.dispatch).toEqual(dispatch);
  reply({ ...review, dispatch: null });
  const final = await model.review(context, { ...plan, tasks: [...plan.tasks, dispatch] }, [paper, other, paper], 1);
  expect(final).toEqual(review);
  expect(call).toHaveBeenCalledTimes(5);
  for (const [, system, input, abort] of call.mock.calls) {
    expect(system + input).not.toContain(settings.key);
    expect(JSON.parse(input).clarification).toEqual(context.clarification);
    expect(abort).toBe(signal);
  }
});

it.each([[1], [-1], [2], [0, 0]].map((depends) => ({ depends })))("rejects invalid task edges $depends", async ({ depends }) => {
  reply({ ...plan, tasks: [first, { ...second, depends }] });
  await expect(model.plan(context)).rejects.toThrow(PMFormatError);
  expect(call).toHaveBeenCalledTimes(1);
});

it("does not call an agent on missing handoffs or a cancelled request", async () => {
  await expect(model.work(context, plan, 1, [])).rejects.toThrow("上游");
  await expect(model.review(context, plan, [paper], 0)).rejects.toThrow("尚未收齐");
  await expect(createModel(settings, AbortSignal.abort()).plan(context)).rejects.toThrow();
  expect(call).not.toHaveBeenCalled();
});

it("blocks invented inline and structured citations, including in a review", async () => {
  reply({ ...paper, text: "未经核实 [E77]" });
  await expect(model.work(context, plan, 0, [])).rejects.toThrow("引用");
  reply({ ...review, cites: ["E1", "E2"] });
  await expect(model.review(context, plan, [paper, other], 0)).rejects.toThrow("引用");
});

it("allows a bounded hypothesis when no materials match", async () => {
  reply({ ...review, sections: [{name: "试验", text: "假设临时标识可撤回。"}], cites: [], gaps: [] });
  const result = await model.review({ ...context, sources: [] }, plan, [other, other], 0);
  expect(result.cites).toEqual([]);
  expect(result.gaps[0]).toContain("推演");
});

it("rejects rework without its first paper and further rework after the final round", async () => {
  reply({ ...review, dispatch: { ...dispatch, depends: [1] } });
  await expect(model.review(context, plan, [paper, other], 0)).rejects.toThrow("依赖");
  reply({ ...review, dispatch });
  await expect(model.review(context, plan, [paper, other], 1)).rejects.toThrow("终审");
});

it("rejects malformed or extra fields without exposing raw replies or retrying", async () => {
  reply({ ...plan, secret: "sensitive" });
  await expect(model.plan(context)).rejects.toThrow(PMFormatError);
  reply("private malformed text");
  await expect(model.work(context, plan, 0, [])).rejects.toThrow("模型未返回完整的 JSON，未采用这份稿件。");
  expect(call).toHaveBeenCalledTimes(2);
});

it.each(["事实", "现状"] as const)("answers %s in exactly one call without dispatch", async (level) => {
  const ctx = { ...context, frame: { ...context.frame, level } };
  const result = {
    title: "望江记录", answer: "旧志记载登山望江 [E1]，无法推断当下视线。",
    decision: "无更新材料", cites: ["E1"], gaps: ["缺现状记录"],
    sections: level === "事实" ? [] : [{ name: "现有材料", text: "仅见旧志转引。" }],
  };
  reply(result);
  expect(await model.quick(ctx)).toEqual(result);
  expect(call).toHaveBeenCalledTimes(1);
  reply({ ...result, dispatch });
  await expect(model.quick(ctx)).rejects.toThrow(PMFormatError);
});

it("skips quick answers without material and rejects ungrounded replies", async () => {
  await expect(model.quick({ ...context, sources: [] })).rejects.toThrow("没有可供核对的资料");
  expect(call).not.toHaveBeenCalled();
  reply({ ...review, cites: [], gaps: [], sections: [] });
  await expect(model.quick(context)).rejects.toThrow("缺少依据");
});

it("normalizes harmless model formatting without accepting ambiguous edges or new sources", async () => {
  reply({ ...plan, tasks: [{ ...first, group: "研究类" }, { ...second, depends: ["0"] }] });
  expect(await model.plan(context)).toEqual(plan);
  reply({ ...paper, cites: [" [E1] ", "E1"] });
  expect(await model.work(context, plan, 0, [])).toEqual(paper);
  reply({ ...plan, tasks: [first, { ...second, depends: [null] }] });
  await expect(model.plan(context)).rejects.toThrow(PMFormatError);
  reply({ ...paper, cites: ["[E9]"] });
  await expect(model.work(context, plan, 0, [])).rejects.toThrow("引用");
  reply({ ...review, sections: [] });
  await expect(model.review(context, plan, [paper, other], 0)).rejects.toThrow("成果正文");
});

it("passes a PM reframe and its rationale to both the extra agent and the final reviewer", async () => {
  const reframe = "哪些历史线索适合居民在山脚阅读？";
  const onUsage = vi.fn();
  const revision = { reframe, originalQuestion: plan.question, reason: dispatch.reason, decision: review.decision };
  const replies = [plan, paper, other, { ...review, sections: [], dispatch: { ...dispatch, reframe } }, paper, review];
  replies.forEach((item, i) => call.mockResolvedValueOnce({ answer: JSON.stringify(item), tokens: 10 + i }));
  await run(context, createModel(settings, signal, onUsage), signal, () => {});
  expect(call).toHaveBeenCalledTimes(6);
  expect(onUsage.mock.calls).toEqual([[10], [11], [12], [13], [14], [15]]);
  const inputs = call.mock.calls.map(([, , input]) => JSON.parse(input));
  expect(call.mock.calls[0][1]).toContain("frame.methods");
  expect(inputs[0].frame.methods).toEqual(context.frame.methods);
  expect(inputs[1].problem).toBe(plan.question);
  expect(inputs[4]).toMatchObject({
    question: context.question, problem: reframe, revision, results: [{ role: first.role, paper }],
  });
  expect(inputs[5]).toMatchObject({ question: context.question, plan: { question: reframe }, round: 1, revision });
});

it("records usage even for a rejected answer and leaves missing usage unknown", async () => {
  const onUsage = vi.fn();
  const measured = createModel(settings, signal, onUsage);
  call.mockResolvedValueOnce({ answer: "{", tokens: 73 });
  await expect(measured.plan(context)).rejects.toThrow(PMFormatError);
  call.mockResolvedValueOnce({ answer: JSON.stringify(plan), tokens: undefined });
  await measured.plan(context);
  expect(onUsage.mock.calls).toEqual([[73]]);
});

it("supplies only the recommended design operations when the PM plans", async () => {
  const { name, why, how, output, stop } = library.journey;
  const ctx = { ...context, frame: { ...context.frame, methods: [{ name, why }] } };
  reply(plan);
  reply(paper);
  reply(review);
  await model.plan(ctx);
  await model.work(ctx, plan, 0, []);
  await model.review(ctx, plan, [paper, other], 0);
  const inputs = call.mock.calls.map(([, , body]) => JSON.parse(body));
  expect(inputs[0].methodGuide).toEqual([{ name, how, output, stop }]);
  expect(inputs[1]).not.toHaveProperty("methodGuide");
  expect(inputs[2]).not.toHaveProperty("methodGuide");
});

it("opts PM into JSON mode only for the official DeepSeek endpoint", async () => {
  const { messageBody } = await vi.importActual<typeof import("@/src/agent-studio/model-service")>(
    "@/src/agent-studio/model-service",
  );
  reply(paper);
  await model.work(context, plan, 0, []);
  const [profile, system, input, , mode] = call.mock.calls[0];
  expect(mode).toBe("deepseek-json");
  expect(system).toContain("一个完整的字符串");
  expect(messageBody(profile, system, input, mode).response_format).toEqual({ type: "json_object" });
  expect(messageBody(profile, system, input)).not.toHaveProperty("response_format");
  expect(messageBody({ ...profile, endpoint: "https://example.org" }, system, input, mode))
    .not.toHaveProperty("response_format");
});

it("derives citations from the response when the model omits a redundant list", async () => {
  reply({text: paper.text});
  expect(await model.work(context,plan,0,[])).toEqual(paper);
  reply({ ...review, cites: undefined });
  expect(await model.review(context,plan,[paper,other],0)).toEqual(review);
  reply({text: "推演 [E7]"});
  await expect(model.work(context,plan,0,[])).rejects.toThrow("引用");
});

it("flattens only explicit text lists and bracketed evidence IDs", async () => {
  const sources = [...context.sources, { ...context.sources[0], id: "E2" }];
  const lines = ["历史视角[E1]。", "现场局限[E2]。"];
  for (const cites of ["【E1、E2】", ["（E1）", "[E2]"], ["[E1][E2]"]]) {
    reply({ text: lines, cites });
    expect(await model.work({ ...context, sources }, plan, 0, []))
      .toEqual({ text: lines.join("\n"), cites: ["E1", "E2"] });
  }
  for (const cites of ["[E1,E99]", ["E1", 9], "[E1-E9]", ["E1", "private"]]) {
    reply({ text: "旧志[E1]", cites });
    await expect(model.work(context, plan, 0, [])).rejects.toThrow(PMFormatError);
  }
});

it("diagnoses invalid structures using only schema field names and error codes", async () => {
  reply({ text: [{ private: "confidential" }], cites: [], confidential: "private" });
  const error = await model.work(context, plan, 0, []).catch((e: Error) => e.message);
  expect(error).toContain("工作稿.text invalid_union");
  expect(error).toContain("工作稿 unrecognized_keys");
  expect(error).not.toMatch(/private|confidential/);
});
