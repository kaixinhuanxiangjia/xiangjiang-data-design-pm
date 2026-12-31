"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  ArrowRight, BookOpen, ChevronDown, CircleStop, Download, GitBranch, ListChecks,
  LoaderCircle, MessageCircleQuestion, Play, Plus, Settings2, Split, X,
} from "lucide-react";
import type { Personal } from "@/src/agent-studio/personal";
import { examples } from "@/src/design-pm/examples";
import { frame, methods } from "@/src/design-pm/frame";
import { demo, run } from "@/src/design-pm/runner";
import { advance, begin, markdown, receive, short, type Trace } from "@/src/design-pm/trace";
import type { Context, Example, PMEvent } from "@/src/design-pm/types";
import Connection from "./Connection";
import Inspector from "./Inspector";
import Workflow, { RoutePreview, type NodeID } from "./Workflow";
import "./design-pm.css";

type Mode = "demo" | "live" | "preview" | "lookup";
const labels = {
  demo: "预写案例 · 未调用模型", live: "个人模型运行",
  preview: "本地预览 · 未调用模型", lookup: "资料检索 · 未调用模型",
};
const paths = [
  { icon: GitBranch, label: "并行设计" },
  { icon: ListChecks, label: "直接答复" },
  { icon: Split, label: "评审补派" },
];

function context(question: string, clarification: string, sources: Context["sources"] = []): Context {
  return { question, clarification, frame: frame(question, clarification), sources };
}
function sample(e: Example) {
  return context(e.question, e.clarification, e.sources);
}
function showcase() {
  const e = examples[0];
  return {
    ...begin(sample(e)), plan: e.plan, papers: Object.fromEntries(e.papers.entries()), review: e.review,
  };
}
function scrollToPanel(selector: string, mobile = false) {
  requestAnimationFrame(() => {
    if (mobile && !window.matchMedia("(max-width: 1000px)").matches) return;
    document.querySelector(selector)?.scrollIntoView({ block: "start" });
  });
}
function save(trace: Trace, mode: Mode) {
  const file = new Blob([markdown(trace, labels[mode])], { type: "text/markdown;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(file);
  a.download = "湘江2035-" + trace.context.frame.level + "-" + Date.now() + ".md";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export default function DesignPM() {
  const [query, setQuery] = useState(examples[0].question);
  const [focus, setFocus] = useState(examples[0].clarification);
  const [include, setInclude] = useState(true);
  const [trace, setTrace] = useState<Trace>(showcase);
  const [mode, setMode] = useState<Mode>("demo");
  const [active, setActive] = useState<NodeID>("answer");
  const [busy, setBusy] = useState(false);
  const [choices, setChoices] = useState(false);
  const [connection, setConnection] = useState<{account:string; personal:Personal} | null>(null);
  const operation = useRef<AbortController | null>(null);
  const library = useRef<HTMLDialogElement>(null);
  const confirm = useRef<HTMLDialogElement>(null);
  const settings = useRef<HTMLDetailsElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => () => operation.current?.abort(), []);

  const question = query.trim(), clarification = focus.trim();
  const guide = frame(question);
  const example = examples.find(e => e.question === question && e.clarification === clarification);
  const info = trace.context.frame;
  const quick = short(trace.context);
  const preview = mode === "preview" || mode === "lookup";
  const invalid = !question || busy;
  const sensitive = [question, clarification].some(v =>
    /\bsk-[a-zA-Z0-9_-]{16,}/.test(v) || (!!connection && v.includes(connection.personal.key)));
  const pick = (id: NodeID) => {
    setActive(id);
    scrollToPanel("#pm-results", true);
  };

  function edit(q: string, c: string) {
    setQuery(q); setFocus(c);
    setTrace(begin(context(q.trim(), c.trim())));
    setMode("preview"); setActive("pm");
  }

  function stop() {
    operation.current?.abort();
    operation.current = null;
    setBusy(false);
    setTrace(s => advance(s, { type: "error", message: "已停止，保留本轮已交稿件。" }));
  }

  async function start(kind: Exclude<Mode, "preview">, e?: Example) {
    if (operation.current || (kind !== "demo" && (sensitive || !question))) return;
    if (kind === "live" && !connection) return;
    const controller = new AbortController();
    operation.current = controller;
    const { signal } = controller;
    const ctx = e ? sample(e) : context(question, clarification);
    if (e) { setQuery(e.question); setFocus(e.clarification); setChoices(false); }
    setBusy(true); setMode(kind); setTrace(begin(ctx)); setActive("pm");
    scrollToPanel(".pm-canvas", true);
    const send = (event: PMEvent) => {
      if (signal.aborted) return;
      setTrace(s => advance(s, event));
      if (event.type === "done") setActive("answer");
      if (event.type === "dispatch") setActive("check");
      if (event.type === "plan") setActive("pm");
    };
    try {
      if (kind === "demo" && e) {
        await run(ctx, demo(e, signal, 1050), signal, send);
      } else {
        const response = await fetch("/atlas-api", {
          method: "POST", cache: "no-store", signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            question, clarification, includeExamples: include,
            ...(kind === "lookup" ? { action: "pm-sources" } : { action: "design-pm", ...connection }),
          }),
        });
        if (kind === "lookup") {
          const data = await response.json();
          if (!response.ok) send({type:"error", message:typeof data.error === "string" ? data.error : "暂时无法查阅资料。"});
          else if (!signal.aborted) {
            send({ type:"context", context:data.context });
            setActive("sources");
            scrollToPanel("#pm-results", true);
          }
        } else await receive(response, send);
      }
    } catch {
      send({type:"error", message:"连接中断，未自动重试。已收到的稿件仍可查看。"});
    } finally {
      if (operation.current === controller) {
        operation.current = null; setBusy(false);
      }
    }
  }
  function openModel() {
    if (connection) confirm.current?.showModal();
    else if (settings.current) {
      settings.current.open = true;
      settings.current.scrollIntoView({block: "nearest"});
    }
  }
  const status = trace.error ? "已停止" : trace.review ? "已完成" :
    busy ? mode === "lookup" ? "正在查阅资料" : trace.reviewing ? "PM 评审中" :
      trace.running.length ? trace.running.map(i => trace.plan?.tasks[i].role).join("、") + " 工作中"
      : quick ? "核对资料中" : "PM 正在规划" : mode === "lookup" ? "检索完成" : "待运行";

  return <main className="dpm">
    <header className="pm-nav">
      <Link href="/" className="pm-brand" aria-label="湘江 2035 首页">
        <svg viewBox="0 0 32 32" width="31" height="31" fill="none" aria-hidden="true">
          <rect width="32" height="32" rx="9" fill="currentColor"/>
          <path d="M5 18 12 9l5 7 4-5 6 8M5 22c8 3 14-5 22-1" stroke="white" strokeWidth="2" strokeLinejoin="round"/>
        </svg>湘江 2035
      </Link>
      <span className="pm-slash">/</span><h1>设计 PM</h1>
      <div className="pm-tools">
        <button onClick={() => library.current?.showModal()}><BookOpen/>方法库</button>
        <button disabled={invalid || sensitive} onClick={() => save(trace,mode)} aria-label="导出研究" title="导出本轮研究 Markdown"><Download/>导出<span>研究</span></button>
      </div>
    </header>
    <div className="pm-layout">
      <aside className="pm-inputs" aria-label="提问与演示">
        <div className="pm-title"><b>研究问题</b>
          <button disabled={busy} className="pm-text" onClick={() => {
            edit("",""); setChoices(true); field.current?.focus();
          }}><Plus size={15}/>新提问</button>
        </div>
        <textarea ref={field} value={query} maxLength={480} rows={3} aria-label="研究问题"
          placeholder="输入地点和你想弄清的问题…" disabled={busy}
          onChange={e => {edit(e.target.value,"");setChoices(true);}}/>
        {question && <div className="pm-clarify">
          <div className="pm-title"><b><MessageCircleQuestion size={16}/>{guide.ask ? "PM 追问" : "补充条件"}</b>
            {guide.ask && <button className="pm-text" disabled={busy} onClick={() => setChoices(!choices)}>
              {choices ? "收起选项" : "换个角度"}</button>}
          </div>
          {guide.ask && <p>{guide.ask}</p>}
          {choices && guide.ask && <div className="pm-options">
            {guide.choices.map(c => <button key={c} aria-pressed={c === focus} disabled={busy}
              onClick={() => edit(query,c)}>{c}</button>)}
          </div>}
          <textarea value={focus} rows={focus.length > 30 ? 3 : 2} maxLength={480} aria-label="补充条件"
            placeholder="选填，留空由 AI 判断" disabled={busy} onChange={e => edit(query,e.target.value)}/>
        </div>}
        {sensitive && <p role="alert">请将密钥从问题和补充条件中移除。</p>}
        {busy ? <button className="pm-primary" onClick={stop}><CircleStop/>停止本轮</button> : <>
          {example && <button className="pm-primary" onClick={() => start("demo",example)}><Play/>重播案例</button>}
          {!example && <button className="pm-primary" disabled={invalid || sensitive}
            onClick={() => start("lookup")}>查看研究路径与资料<ArrowRight/></button>}
          <button className="pm-secondary" disabled={invalid || sensitive} onClick={openModel}>
            {connection ? "用模型运行" : "接入个人模型"}<ArrowRight/>
          </button>
        </>}
        <div className="pm-cases">
          <div className="pm-title"><b>案例演示</b><span>不消耗额度</span></div>
          {examples.map((e,i) => {
            const {icon:Icon,label} = paths[i];
            return <button key={e.id} disabled={busy} aria-pressed={e === example && mode === "demo"}
              onClick={() => start("demo", e)}>
              <Icon/><span>{e.name}<small>{label}</small></span><Play size={13}/>
            </button>;
          })}
        </div>
        <details className="pm-settings" ref={settings}>
          <summary><Settings2 size={16}/>个人模型与资料<ChevronDown size={15}/></summary>
          <label className="pm-toggle"><input type="checkbox" checked={include} disabled={busy}
            onChange={e => {setInclude(e.target.checked);edit(query,focus);}}/>检索时加入同山的示例公开资料</label>
          {example && <button className="pm-text" disabled={busy} onClick={() => start("lookup")}>先查看可用资料 →</button>}
          <Connection onChange={setConnection} busy={busy}/>
          {connection && <button disabled={invalid || sensitive} className="pm-primary" onClick={openModel}>用模型运行</button>}
        </details>
      </aside>

      <section className="pm-canvas" aria-label="PM 协作过程">
        <div className="pm-caption">
          <div className="pm-meta"><span>{question ? info.level + "题" : "新问题"}</span>{labels[mode]}</div>
          <h2>{!question ? "想研究湘江沿岸的什么问题？" : trace.plan?.question ?? info.goal}</h2>
          {question && <button className="pm-method" onClick={() => pick("pm")}>
            {trace.plan?.method ?? info.methods.map(m => m.name).join(" · ")}<ArrowRight size={15}/>
          </button>}
        </div>
        {question ? <>
          <div className="pm-bar"><b>{preview ? "研究路径" : "Agent 协作"}</b>
            <span role="status">{busy && <LoaderCircle className="pm-spin" size={15}/>}{status}</span>
          </div>
          {trace.error && <div className="pm-error" role="alert">{trace.error}</div>}
          {preview ? <RoutePreview trace={trace}/> :
            <Workflow key={trace.plan?.tasks.length ?? 0} trace={trace} active={active} pick={pick}/>}
          {!preview && <div className="pm-hint">{quick ? "只核实本次问题，不展开方案设计。" : "点选节点，查看分工、依据和交接稿。"}</div>}
        </> : <div className="pm-empty">
          <MessageCircleQuestion size={32}/><h3>从一个具体问题开始</h3>
          <p>问现状，PM 会判断哪些事实能核实。问设计，PM 会进一步了解你的目标，再选择方法和分工。</p>
        </div>}
      </section>
      {question ? <Inspector trace={trace} active={active} pick={pick} preview={preview}
        searched={mode === "lookup"} loading={busy && mode === "lookup"}/> :
        <aside className="pm-results"><article><small>试着提问</small>
          {["岳麓山有哪些历史资源？","黑麋峰的音乐节适合持续办下去吗？","如何改善岳麓山与湘江的联系？"].map(q =>
            <button key={q} className="pm-paperLink" onClick={() => {edit(q,"");scrollToPanel(".pm-inputs",true);}}>{q}</button>)}
        </article></aside>}
    </div>
    <dialog className="pm-dialog" ref={library}>
      <form method="dialog"><h2>设计方法库</h2><button aria-label="关闭"><X size={20}/></button></form>
      <p>初筛按问题给出建议。实时运行时，设计 PM 可以根据证据更换方法，或提早结束。</p>
      {methods.map(m => <section key={m.name}><b>{m.name}</b><p>{m.why}</p></section>)}
    </dialog>
    <dialog className="pm-dialog" ref={confirm}>
      <form method="dialog"><h2>运行前确认</h2><button aria-label="关闭"><X size={20}/></button></form>
      <p>本轮使用 {connection?.personal.model}。问题、补充、匹配到的公开资料和工作稿会经本站发送至所选服务商，按其标准计费。</p>
      <p>{include ? "允许使用同山的示例公开资料。" : "仅查训练台对外发布的资料。"}
        {quick ? "只核对本题，最多 1 次模型请求，无资料时为 0 次。" : "最多 9 次模型请求，含一次补派和终审。缺少资料时仅作假设推演。"}
        不自动重试。本轮记录仅在此页保留。</p>
      <button disabled={!connection || invalid || sensitive} className="pm-primary" onClick={() => {
        confirm.current?.close(); void start("live");
      }}>确认运行</button>
    </dialog>
  </main>;
}
