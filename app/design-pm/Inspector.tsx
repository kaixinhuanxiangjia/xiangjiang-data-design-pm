import { ArrowUpRight, BookOpen, CheckCircle2, FileText, Waypoints } from "lucide-react";
import { frame } from "@/src/design-pm/frame";
import { short, type Trace } from "@/src/design-pm/trace";
import type { NodeID, PickNode } from "./Workflow";

type Props = { trace: Trace; active: NodeID; pick: PickNode; preview: boolean; loading: boolean; searched: boolean };

function Details({ trace, active, pick, preview, loading, searched }: Props) {
  const { context, plan, extra, papers, review, running } = trace;
  const { frame: f, sources } = context;
  function cites(ids: string[]) {
    return ids.length ? <div className="pm-cites">引用依据
      {ids.map((id, i) => <button key={i} onClick={() => {
        pick("sources");
        requestAnimationFrame(() => document.getElementById("pm-" + id)?.scrollIntoView({block:"nearest"}));
      }}>{id}</button>)}
    </div> : null;
  }
  if (active === "sources") return <>
    <h2>本轮资料</h2>
    {loading ? <p>正在检索…</p> : sources.length === 0
      ? <p>{preview && !searched ? "可先免费查阅本次问题对应的资料。" : "没有命中相符的资料。当前无法据此确认事实。"}</p>
      : <p>以下为资料摘录。可打开来源核对原文、时间和适用范围。</p>}
    {sources.map(s => <section id={"pm-" + s.id} key={s.id}>
      <small>{s.id}　{ s.direction }</small>
      <h3>{/^https?:\/\//i.test(s.url)
        ? <a href={s.url} rel="noreferrer" target="_blank">{s.title} <ArrowUpRight size={14}/></a>
        : s.title}</h3>
      <p>{s.excerpt}</p>
    </section>)}
  </>;
  if (active === "pm") {
    const prompt = frame(context.question).ask;
    return <>
      <small>问题理解</small>
      <h2>{f.intent}</h2>
      {prompt && <section><h3>PM 追问</h3><p>{prompt}</p>
        <p>{context.clarification || "未指定偏好，按问题本身判断。"}</p></section>}
      <section><h3>待检验的假设</h3><p>{f.assumption}</p></section>
      {plan ? <section><h3>{plan.method}</h3><p>{plan.why}</p><p>{plan.strategy}</p></section>
        : f.methods.map(m => <section key={m.name}><h3>{m.name}</h3><p>{m.why}</p></section>)}
      <section><h3>为什么查这些方向</h3>
        {f.directions.map(d => <p key={d.id}><b>{d.name}</b>　{d.reason}</p>)}
      </section>
      <section><h3>结束条件</h3><p>{plan?.stop ?? f.stop}</p></section>
    </>;
  }
  if (active === "check" || active === "again") {
    const first = active === "check" && extra;
    return <>
      <small>设计 PM · 评审</small>
      <h2>{first ? "补派一项任务" : review ? "结束本轮研究" : "检查交付条件"}</h2>
      <p>{first ? first.decision : review?.decision ?? "等待工作稿与评审结果。"}</p>
      {first && plan && <section><h3>原判断缺在哪里</h3><p>{first.reason}</p>
        <button className="pm-text" onClick={() => pick(plan.tasks.length - 1)}>看补交稿 →</button></section>}
      <section><h3>原定结束条件</h3><p>{plan?.stop ?? f.stop}</p></section>
    </>;
  }
  if (typeof active === "number" && plan) {
    const t = plan.tasks[active];
    const paper = papers[active];
    return <>
      <small>{t.group}类 Agent　/　{paper ? "已交稿" : running.includes(active) ? "执行中" : "等待中"}</small>
      <h2>{t.role}</h2>
      <p>{t.job}</p>
      <section><h3>收到的上游稿件</h3>
        {t.depends.length === 0 ? <p>直接查阅本轮资料，可以独立开始。</p>
          : t.depends.map(i => <button key={i} className="pm-paperLink" onClick={() => pick(i)}>
            {plan.tasks[i].role} · {plan.tasks[i].output} ↗</button>)}
      </section>
      <section><h3>{t.output}</h3><p>{paper?.text ?? "尚未交稿。"}</p>{cites(paper?.cites ?? [])}</section>
      <section><h3>交给谁</h3>
        {plan.tasks.some(next => next.depends.includes(active)) ?
          plan.tasks.map((next, i) => next.depends.includes(active)
            ? <button key={i} className="pm-paperLink" onClick={() => pick(i)}>{next.role} ↗</button>
            : null) : <p>设计 PM 汇总评审</p>}
      </section>
    </>;
  }
  if (!review) return <>
    <h2>{trace.error ? "研究已中断" : preview ? "准备研究" : "等待交付"}</h2>
    <p>{preview ? "先查资料，或接入个人模型执行研究。预览只显示方法与检索范围。" : "点选协作图上的岗位，查看分工、交接与已完成的内容。"}</p>
  </>;
  return <>
    <small><CheckCircle2 size={14}/>{short(context) ? "直接答复" : f.level === "设计" ? "设计小样" : "研究判断"}</small>
    <h2>{review.title}</h2>
    <p className="pm-lead">{review.answer}</p>
    {cites(review.cites)}
    <div className="pm-decision"><b>{short(context) ? "为什么到此结束" : "PM 的取舍"}</b>
      <p>{review.decision}</p>
      {extra && <button className="pm-text" onClick={() => pick("check")}>查看补派理由 →</button>}
    </div>
    {review.sections.map((s, i) => <section key={i}><h3>{s.name}</h3><p>{s.text}</p></section>)}
    {review.gaps.length > 0 && <section><h3>仍待核实</h3>
      <ul>{review.gaps.map((g,i) => <li key={i}>{g}</li>)}</ul></section>}
  </>;
}

export default function Inspector(props: Props) {
  const { active, pick, trace } = props;
  const tab = active === "sources" || active === "answer" ? active : "pm";
  return <aside className="pm-results" id="pm-results" aria-label="研究详情">
    <div className="pm-tabs">
      <button aria-pressed={tab === "answer"} onClick={() => pick("answer")}><FileText/>成果</button>
      <button aria-pressed={tab === "pm"} onClick={() => pick("pm")}><Waypoints/>分工</button>
      <button aria-pressed={tab === "sources"} onClick={() => pick("sources")}><BookOpen/>资料 {trace.context.sources.length}</button>
    </div>
    <article key={active}><Details {...props}/></article>
  </aside>;
}
