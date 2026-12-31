import { afterEach, expect, it, vi } from "vitest";
import { examples } from "@/src/design-pm/examples";
import { frame } from "@/src/design-pm/frame";
import {
  describe as describeEvent, elapsed, fresh, progress, recorded, replay,
  type Recording, type RecordStep,
} from "@/src/design-pm/session";
import type { Example, PMEvent } from "@/src/design-pm/types";

const model = "offline-test";
const [, quick, branching] = examples;
const { plan, papers, review } = branching;
const { task, reason, decision, paper } = branching.extra!;
const reframe = "怎样比较活动前后同一户家庭的净收入？";
function first({ question, clarification, sources }: Example): PMEvent {
  return { type: "context", context: { question, clarification, sources, frame: frame(question, clarification) } };
}
function log(...events: PMEvent[]): Recording {
  return { model, events: events.map((event, i) => ({ ms: i * 550, event })) };
}

const study = log(
  first(branching),
  { type: "plan", plan },
  { type: "start", index: 0 },
  { type: "start", index: 1 },
  { type: "paper", index: 1, paper: papers[1] },
  { type: "usage", tokens: 46 },
  { type: "paper", index: 0, paper: papers[0] },
  { type: "reviewing" },
  { type: "dispatch", task, reason, decision, reframe },
  { type: "start", index: 2 },
  { type: "paper", index: 2, paper },
  { type: "reviewing" },
  { type: "usage", tokens: 125 },
  { type: "done", review },
);

afterEach(() => { vi.useRealTimers(); });

it("回放保留真实交稿顺序、补派缘由、问题变化与用量，和直接打开同一记录的结果一致", async () => {
  vi.useFakeTimers();
  const opened = recorded(study, "研究回放");
  let state = fresh(branching.question, branching.clarification, model, "研究回放");
  const initial = state;
  const lines: string[] = [];
  const playing = replay(study.events, new AbortController().signal, step => {
    state = progress(state, step);
    lines.push(describeEvent(step.event, state.trace));
    if (step.event.type === "paper" && step.event.index === 1) {
      expect(state.trace.running).toEqual([0]);
      expect(state.trace.papers[0]).toBeUndefined();
    }
    if (step.event.type === "dispatch") {
      expect(state.trace.plan?.tasks).toEqual([...plan.tasks, task]);
      expect(state.trace.plan?.question).toBe(reframe);
      expect(state.trace.extra).toEqual({ originalQuestion: plan.question, reason, decision, reframe });
      expect(state.trace.reviewing).toBe(false);
      expect(state.trace.review).toBeUndefined();
    }
  });
  expect(state.steps).toEqual([study.events[0]]);
  await vi.runAllTimersAsync();
  await playing;
  expect(initial).toMatchObject({ steps: [], trace: { running: [], papers: {}, context: { sources: [] } } });
  expect(state).toEqual(opened);
  expect(state.steps).toEqual(study.events);
  expect(state.trace).toMatchObject({ review, tokens: 171, running: [], papers: { 2: paper } });
  expect(lines[0]).toContain(branching.sources.length + " 条资料");
  expect(lines[1]).toContain(plan.method);
  expect(lines[2]).toContain(plan.tasks[0].role);
  expect(lines[4]).toContain(plan.tasks[1].output);
  expect(lines[5]).toBe("");
  expect(lines[8]).toContain(reason);
  expect(lines[8]).toContain("重新界定");
  for (const upstream of plan.tasks) expect(lines[9]).toContain(upstream.role);
  expect(lines.at(-1)).toContain(review.decision);
});

it("事实题只回放资料和直接答复，不创建工作岗位或虚构用量", () => {
  const done: PMEvent = { type: "done", review: quick.review };
  const opened = recorded(log(first(quick), done), "直接答复");
  expect(opened).toMatchObject({ model, label: "直接答复", trace: {
    context: { question: quick.question, sources: quick.sources }, papers: {}, review: quick.review,
  } });
  expect(opened.trace.plan).toBeUndefined();
  expect(opened.trace.tokens).toBeUndefined();
  expect(describeEvent(done, opened.trace)).toContain("直接答复");
});

it("拒绝没有起始上下文、未完成或已中断的记录", () => {
  for (const events of [
    [], study.events.slice(1), study.events.slice(0, -1),
    log(first(quick), { type: "error", message: "已停止" }).events,
  ]) {
    expect(() => recorded({ model, events }, "回放")).toThrow("缺少完整的研究记录");
  }
});

it("压缩播放时间并限制快慢，保留原事件时间，用量事件不额外停顿", async () => {
  vi.useFakeTimers();
  const steps: RecordStep[] = [
    { ms: 320, event: first(quick) },
    { ms: 330, event: { type: "usage", tokens: 21 } },
    { ms: 335, event: { type: "usage", tokens: 8 } },
    { ms: 350, event: { type: "done", review: quick.review } },
  ];
  const observed: RecordStep[] = [];
  const playing = replay(steps, new AbortController().signal, step => observed.push(step));
  expect(observed).toEqual(steps.slice(0, 3));
  await vi.advanceTimersByTimeAsync(249);
  expect(observed).toHaveLength(3);
  await vi.advanceTimersByTimeAsync(1);
  await playing;
  expect(observed).toEqual(steps);

  const long: RecordStep[] = [
    { ms: 0, event: first(branching) },
    { ms: 4000, event: { type: "plan", plan } },
    { ms: 74000, event: { type: "start", index: 0 } },
  ];
  const seen: number[] = [];
  const pending = replay(long, new AbortController().signal, step => seen.push(step.ms));
  await vi.advanceTimersByTimeAsync(799);
  expect(seen).toEqual([0]);
  await vi.advanceTimersByTimeAsync(1);
  expect(seen).toEqual([0, 4000]);
  await vi.advanceTimersByTimeAsync(1999);
  expect(seen).toHaveLength(2);
  await vi.advanceTimersByTimeAsync(1);
  await pending;
  expect(seen).toEqual([0, 4000, 74000]);
  expect(elapsed(59999)).toBe("00:59");
  expect(elapsed(74000)).toBe("01:14");
});

it("开始前或等待中取消回放，立即停止发送且不遗留定时器", async () => {
  vi.useFakeTimers();
  const send = vi.fn();
  const reason = new Error("停止回放");
  await expect(replay(study.events, AbortSignal.abort(reason), send)).rejects.toBe(reason);
  expect(send).not.toHaveBeenCalled();
  const controller = new AbortController();
  const pending = replay(study.events, controller.signal, send);
  await vi.advanceTimersByTimeAsync(50);
  expect(vi.getTimerCount()).toBe(1);
  controller.abort(reason);
  await expect(pending).rejects.toBe(reason);
  expect(vi.getTimerCount()).toBe(0);
  await vi.runAllTimersAsync();
  expect(send).toHaveBeenCalledExactlyOnceWith(study.events[0]);
});
