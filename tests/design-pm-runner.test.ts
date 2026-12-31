import { expect, it, vi } from "vitest";
import { examples } from "@/src/design-pm/examples";
import { frame } from "@/src/design-pm/frame";
import { run, demo } from "@/src/design-pm/runner";
import type { Context, Example, PMEvent, Plan } from "@/src/design-pm/types";

const { yuelu, xiufeng, heimifeng } = Object.fromEntries(examples.map(x => [x.id, x]));
function context({ question, clarification, sources }: Example): Context {
  return { question, clarification, sources, frame: frame(question, clarification) };
}
function setup(ex = yuelu) {
  const controller = new AbortController();
  const signal = controller.signal;
  const model = demo(ex, signal, 0);
  const events: PMEvent[] = [];
  const emit = (e: PMEvent) => { events.push(e); };
  return { model, events, emit, signal, controller, ctx: context(ex) };
}

it.each(examples.map(x => [x.name, x] as const))("replays %s with the production scheduler", async (_, example) => {
  const { ctx, model, signal, events, emit } = setup(example);
  const initial = structuredClone(example.plan);
  await run(ctx, model, signal, emit);
  expect(events[0]).toEqual({ type: "context", context: ctx });
  expect(events.at(-1)).toEqual({ type: "done", review: example.review });
  expect(events.filter(e => e.type === "paper")).toHaveLength(example.papers.length + Number(!!example.extra));
  expect(events.filter(e => e.type === "reviewing")).toHaveLength(example.extra ? 2 : example.papers.length ? 1 : 0);
  expect(events.filter(e => e.type === "dispatch")).toHaveLength(example.extra ? 1 : 0);
  if (example.extra) expect(events.find(e => e.type === "dispatch")).toMatchObject({ task: example.extra.task, reason: example.extra.reason });
  expect(example.plan).toEqual(initial);
});

it.each(["事实", "现状"] as const)("answers %s without planning, and skips the model if no evidence", async level => {
  const {ctx, model, signal, events, emit} = setup(xiufeng);
  ctx.frame.level = level;
  const quick = vi.spyOn(model, "quick");
  const plan = vi.spyOn(model, "plan");
  await run({ ...ctx, sources: [] }, model, signal, emit);
  expect(quick).not.toHaveBeenCalled();
  expect(events.at(-1)).toMatchObject({ type: "done", review: { cites: [], title: "暂时无法确认" } });
  await run(ctx, model, signal, emit);
  expect(quick).toHaveBeenCalledTimes(1);
  expect(plan).not.toHaveBeenCalled();
  expect(events.map(e => e.type)).toEqual(["context","done","context","done"]);
});

it("starts a child before an unrelated branch finishes, sending only declared dependencies", async () => {
  const {model, ctx, signal, emit, events} = setup();
  const plan = structuredClone(yuelu.plan);
  plan.tasks[2].depends = [0];
  model.plan = async () => plan;
  let finishSlow!: () => void;
  const slow = new Promise<void>(resolve => {finishSlow = resolve;});
  const work = vi.spyOn(model, "work").mockImplementation(async (_ctx, _p, index) => {
    if (index === 1) await slow;
    if (index === 2) finishSlow();
    return yuelu.papers[index];
  });
  await run(ctx, model, signal, emit);
  expect(events.filter(e => e.type === "start").map(e => e.index)).toEqual([0, 1, 2]);
  const start = events.findIndex(e => e.type === "start" && e.index === 2);
  expect(start).toBeLessThan(events.findIndex(e => e.type === "paper" && e.index === 1));
  expect(start).toBeGreaterThan(events.findIndex(e => e.type === "paper" && e.index === 0));
  expect(work.mock.calls[2][3]).toEqual([{ role: plan.tasks[0].role, paper: yuelu.papers[0] }]);
});

it("stops on a cancelled demo and leaves no pending timers", async () => {
  vi.useFakeTimers();
  try {
    const {ctx, signal, emit, events, controller} = setup();
    const pending = run(ctx, demo(yuelu, signal), signal, emit);
    await vi.advanceTimersByTimeAsync(680);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(events.map(x => x.type)).toEqual(["context", "plan", "start", "start"]);
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

it("rejects cycles before starting any task", async () => {
  const {model, ctx, signal, emit, events} = setup();
  const bad: Plan = structuredClone(yuelu.plan);
  bad.tasks[0].depends = [2];
  model.plan = async () => bad;
  await expect(run(ctx, model, signal, emit)).rejects.toThrow("依赖");
  expect(events.map(e => e.type)).toEqual(["context"]);
});

it("rejects a second dispatch without launching further work", async () => {
  const {model, ctx, signal, emit, events} = setup(heimifeng);
  const evaluate = model.review;
  model.review = (ctx, plan, papers) => evaluate(ctx, plan, papers, 0);
  await expect(run(ctx, model, signal, emit)).rejects.toThrow("补派一次");
  expect(events.filter(e => e.type === "dispatch")).toHaveLength(1);
  expect(events.filter(e => e.type === "start")).toHaveLength(3);
  expect(events.at(-1)?.type).toBe("reviewing");
});

it("bounds the largest plan to nine model calls even when the PM reframes the question", async () => {
  const example = structuredClone(heimifeng);
  const reframe = "什么用工条件才会带来净增收？";
  example.extra!.reframe = reframe;
  while (example.plan.tasks.length < 5) {
    example.plan.tasks.push({ ...example.plan.tasks[0], role: "核对 " + example.plan.tasks.length });
    example.papers.push(example.papers[0]);
  }
  const { ctx, model, signal, emit, events } = setup(example);
  const plan = vi.spyOn(model, "plan");
  const work = vi.spyOn(model, "work");
  const review = vi.spyOn(model, "review");
  await run(ctx, model, signal, emit);
  expect(plan).toHaveBeenCalledTimes(1);
  expect(work).toHaveBeenCalledTimes(6);
  expect(review).toHaveBeenCalledTimes(2);
  expect(events.filter(e => e.type === "dispatch")).toEqual([
    { type: "dispatch", reframe, task: example.extra!.task, reason: example.extra!.reason, decision: example.extra!.decision },
  ]);
  expect(work.mock.calls[4][1].question).toBe(heimifeng.plan.question);
  expect(work.mock.calls[5][1].question).toBe(reframe);
  expect(review.mock.calls[1][1].question).toBe(reframe);
  expect(ctx.question).toBe(heimifeng.question);
});

it("does not emit late papers or start their children when a sibling fails", async () => {
  const {model, ctx, signal, emit, events} = setup();
  let release!: () => void;
  const slow = new Promise<void>(resolve => {release = resolve;});
  model.work = async (_ctx, _p, index) => {
    if (index === 1) throw new Error("上游调用失败");
    await slow;
    return yuelu.papers[index];
  };
  await expect(run(ctx, model, signal, emit)).rejects.toThrow("上游调用失败");
  release();
  await new Promise<void>(resolve => setImmediate(resolve));
  expect(events.map(e => e.type)).toEqual(["context", "plan", "start", "start"]);
});
