import type { createModel } from "./model";
import type { Context, Example, Paper, PMEvent, Plan, Revision, Task } from "./types";

type Team = ReturnType<typeof createModel>;

// Plans arrive topologically ordered. Reject broken edges before paying for any work.
function checkEdges(tasks: Task[]) {
  tasks.forEach(({ depends }, index) => {
    if (new Set(depends).size !== depends.length ||
        depends.some(i => !Number.isInteger(i) || i < 0 || i >= index))
      throw new Error("任务依赖无效，无法执行。");
  });
}

export async function run(
  ctx: Context,
  model: Team,
  signal: AbortSignal,
  emit: (e: PMEvent) => void,
): Promise<void> {
  let ended = false;
  const send = (e: PMEvent) => {
    signal.throwIfAborted();
    if (ended) return;
    emit(e);
    signal.throwIfAborted();
  };
  send({ type: "context", context: ctx });
  if (ctx.frame.level === "事实" || ctx.frame.level === "现状") {
    const review = ctx.sources.length
      ? await model.quick(ctx)
      : {
          title: "暂时无法确认",
          answer: "当前资料没有命中可直接核对的依据，无法确认所问情况。",
          decision: "缺少对应资料，直接说明边界，未调用模型。",
          gaps: ["没有匹配本次问题的可用资料。"],
          sections: [], cites: [],
        };
    if (review.dispatch) throw new Error("简答不允许追加任务。");
    send({ type: "done", review });
    return;
  }

  let plan = await model.plan(ctx);
  if (!plan.tasks.length || plan.tasks.length > 6) throw new Error("研究计划须包含 1 至 5 项任务。");
  checkEdges(plan.tasks);
  send({ type: "plan", plan });

  // Each child waits only for its own input papers, not an unrelated slow branch.
  const jobs: Promise<Paper>[] = [];
  let revision: Revision | undefined;
  async function execute(p: Plan, index: number) {
    const upstream = await Promise.all(p.tasks[index].depends.map(async i => ({
      role: p.tasks[i].role,
      paper: await jobs[i],
    })));
    if (ended) throw new Error("调度已结束。");
    send({ type: "start", index });
    const paper = await model.work(ctx, p, index, upstream, revision);
    send({ type: "paper", index, paper });
    return paper;
  }
  try {
    for (let round = 0; round <= 1; round++) {
      while (jobs.length < plan.tasks.length) jobs.push(execute(plan, jobs.length));
      const papers = await Promise.all(jobs);
      send({ type: "reviewing" });
      const review = await model.review(ctx, plan, papers, round === 0 ? 0 : 1, revision);
      if (!review.dispatch) {
        send({ type: "done", review });
        return;
      }
      if (round) throw new Error("本轮已补派一次，停止继续调用。");
      const { reason, reframe: proposed, ...task } = review.dispatch;
      if (!task.depends.length) throw new Error("补派任务须指定上游工作稿。");
      const originalQuestion = plan.question;
      const reframe = proposed?.trim() && proposed.trim() !== originalQuestion ? proposed.trim() : undefined;
      revision = { originalQuestion, reason, decision: review.decision, reframe };
      // Keep the first plan immutable. The extra agent and final PM both see
      // the revised question and the reason for this single follow-up.
      plan = { ...plan, question: reframe ?? originalQuestion, tasks: [...plan.tasks, task] };
      checkEdges(plan.tasks);
      send({ type: "dispatch", task, reason, decision: review.decision, reframe });
    }
  } finally {
    // A sibling may still finish after another branch failed. Never send late events.
    ended = true;
  }
}

export function demo(example: Example, signal: AbortSignal, delay = 650): Team {
  function wait() {
    signal.throwIfAborted();
    if (delay <= 0) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      const abort = () => {
        clearTimeout(timer);
        reject(signal.reason);
      };
      const timer = setTimeout(() => {
        signal.removeEventListener("abort", abort);
        resolve();
      }, delay);
      signal.addEventListener("abort", abort, { once: true });
    });
  }
  return {
    async quick() {
      await wait();
      return example.review;
    },
    async plan() {
      await wait();
      return example.plan;
    },
    async work(_ctx, _plan, index) {
      await wait();
      const result = index === example.papers.length ? example.extra?.paper : example.papers[index];
      if (!result) throw new Error("案例缺少工作稿。");
      return result;
    },
    async review(_ctx, _plan, _papers, round) {
      await wait();
      const extra = example.extra;
      return !round && extra
        ? { ...example.review, decision: extra.decision, dispatch: { ...extra.task, reason: extra.reason, reframe: extra.reframe } }
        : example.review;
    },
  };
}

