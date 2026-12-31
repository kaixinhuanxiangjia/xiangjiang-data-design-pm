import type { Context, Paper, Plan, PMEvent, Review, Revision } from "./types";

export type Trace = {
  context: Context;
  plan?: Plan;
  running: number[];
  papers: Record<number, Paper>;
  extra?: Revision;
  tokens?: number;
  reviewing?: boolean;
  review?: Review;
  error?: string;
};

export function begin(context: Context): Trace {
  return { context, running: [], papers: {} };
}

export function advance(s: Trace, event: PMEvent): Trace {
  switch (event.type) {
    case "context": return begin(event.context);
    case "usage": return { ...s, tokens: (s.tokens ?? 0) + event.tokens };
    case "plan": return { ...s, plan: event.plan };
    case "start": return { ...s, running: [...s.running, event.index] };
    case "paper": return {
      ...s, running: s.running.filter(i => i !== event.index),
      papers: { ...s.papers, [event.index]: event.paper },
    };
    case "reviewing": return { ...s, reviewing: true };
    case "dispatch": {
      if (!s.plan) throw new Error("缺少原始计划");
      const { task, reason, decision, reframe } = event;
      const originalQuestion = s.plan.question;
      return {
        ...s, reviewing: false, extra: { originalQuestion, reason, decision, reframe },
        plan: { ...s.plan, question: reframe ?? originalQuestion, tasks: [...s.plan.tasks, task] },
      };
    }
    case "done": return { ...s, reviewing: false, review: event.review };
    case "error": return { ...s, reviewing: false, running: [], error: event.message };
  }
}

export function short(ctx: Context) {
  return ctx.frame.level === "事实" || ctx.frame.level === "现状";
}

export async function receive(response: Response, send: (e: PMEvent) => void) {
  if (!response.ok) {
    const json = await response.json().catch(() => null);
    send({ type: "error", message: typeof json?.error === "string" && json.error
      ? json.error : "请求被拒绝，请检查登录与配置。" });
    return;
  }
  if (!response.body) throw new Error("缺少响应内容");
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      buffer += value ?? "";
      const lines = buffer.split("\n");
      buffer = done ? "" : lines.pop()!;
      for (const line of lines) {
        if (!line.trim()) continue;
        let e: PMEvent;
        try {
          e = JSON.parse(line);
        } catch {
          throw new Error("收到的调度记录不完整，已保留此前的工作稿。");
        }
        send(e);
        if (e.type === "done" || e.type === "error") return;
      }
      if (done) throw new Error("响应提前结束");
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

// Generated content is plain text. Escape active Markdown inside exported values.
function plain(text: string) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/[\\\[\]!*_\x60~|#]/g, "\\$&");
}

export function markdown(trace: Trace, mode: string): string {
  const { context: { question, clarification, frame, sources }, plan, review, extra, papers } = trace;
  const out = [
    "# 湘江 2035 · " + plain(review?.title ?? "研究路径"),
    mode + " · " + frame.level,
    "## 原问题", plain(question),
    ...(clarification ? ["补充条件　" + plain(clarification)] : []),
    "## 设计 PM", plain(extra?.originalQuestion ?? plan?.question ?? frame.goal),
    "待检验的假设　" + plain(frame.assumption),
    ...(plan ? [plain(plan.method), plain(plan.why), plain(plan.strategy)]
      : frame.methods.map(m => m.name + "　" + m.why)),
    "结束条件　" + plain(plan?.stop ?? frame.stop),
    "检索方向　" + frame.directions.map(d => d.name).join("、"),
  ];
  const refs = (ids: string[]) => ids.length ? "依据　" + ids.join("、") : "未引用外部资料";
  plan?.tasks.forEach((task, i) => {
    if (extra && i === plan.tasks.length - 1) {
      out.push("## PM 复审与补派", plain(extra.reason), plain(extra.decision));
      if (extra.reframe)
        out.push("原研究问题　" + plain(extra.originalQuestion), "重构后的问题　" + plain(extra.reframe));
    }
    out.push("### " + (i + 1) + ". " + plain(task.role) + " · " + task.group,
      task.depends.length ? "接收　" + task.depends.map(n => plain(plan.tasks[n].role)).join("、") : "独立开展",
      plain(task.job), "交付　" + plain(task.output));
    if (papers[i]) out.push(plain(papers[i].text), refs(papers[i].cites));
  });
  if (review) {
    out.push("## PM 判断", plain(review.decision), "## " + plain(review.title), plain(review.answer));
    review.sections.forEach(s => out.push("### " + plain(s.name), plain(s.text)));
    out.push(refs(review.cites));
    if (review.gaps.length) out.push("### 仍待核实", ...review.gaps.map(g => "- " + plain(g)));
  }
  if (trace.error) out.push("本轮已停止　" + plain(trace.error));
  if (trace.tokens !== undefined) out.push("模型已报告用量　" + trace.tokens + " tokens");
  out.push("## 本轮资料");
  if (!sources.length) out.push("未取得可核对资料。");
  for (const s of sources) {
    out.push("### " + s.id + " · " + plain(s.direction) + "　" + plain(s.title), plain(s.excerpt));
    if (/^https?:\/\//i.test(s.url)) out.push("<" + s.url.replace(/[<>\r\n]/g, encodeURIComponent) + ">");
  }
  return out.join("\n\n") + "\n";
}
