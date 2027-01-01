"use client";

import { useId, useRef, useState } from "react";
import { ArrowLeft, ArrowUpRight, BookOpen, ChevronDown, ChevronRight, FileText, ListChecks } from "lucide-react";
import type { Trace } from "@/src/design-pm/trace";
import type { PickNode } from "../design-pm/Workflow";
import styles from "./Findings.module.css";

const labels = { 事实: "事实核验", 现状: "现状梳理", 研究: "研究判断", 设计: "设计成果" };
const mountains = ["书堂山","麻潭山","鹅羊山","秀峰山","谷山","岳麓山","凤凰山","天马山","狮峰山","大王山","昭山","黑麋峰"];

function external(url: string) {
  try {
    const source = new URL(url);
    return /^https?:$/.test(source.protocol) && !source.username && !source.password
      ? source.href : undefined;
  } catch {
    return undefined;
  }
}

export default function Findings({ trace, pick, mode, focusMountain }: {
  trace: Trace;
  pick: PickNode;
  mode: string;
  focusMountain?: (name:string) => void;
}) {
  const { context: { question, clarification, frame, sources }, plan, review, extra, papers } = trace;
  const prefix = useId();
  const previous = useRef<HTMLButtonElement | null>(null);
  const [opened, setOpened] = useState<string | null>();
  const [jumped, setJumped] = useState(false);
  if (!review) return null;

  const byId = new Map(sources.map(s => [s.id, s]));
  const cited = Array.from(new Set(review.cites)).filter(id => byId.has(id));
  const first = cited[0] ?? sources[0]?.id;
  const expanded = opened === undefined ? first : opened;
  const ordered = [...sources].sort((a, b) => Number(cited.includes(b.id)) - Number(cited.includes(a.id)));

  function cite(id: string, index: number) {
    const source = byId.get(id);
    if (!source) return <span key={index}>[{id}]</span>;
    return <button key={index} type="button" className={styles.citation}
      title={source.title} aria-label={"查看依据 " + id + "，" + source.title}
      aria-controls={prefix + id}
      onClick={event => {
        previous.current = event.currentTarget;
        setOpened(id);
        setJumped(true);
        requestAnimationFrame(() => {
          const card = document.getElementById(prefix + id);
          card?.querySelector("button")?.focus({ preventScroll: true });
          card?.scrollIntoView({ block: "nearest" });
        });
      }}>{id}</button>;
  }

  // Only recognized evidence IDs are interactive. The rest remains plain text.
  function text(value: string) {
    const mountainLinks = (part: string, key: string) => {
      if (!focusMountain) return part;
      const pattern = new RegExp("(" + mountains.join("|") + ")", "g");
      return part.split(pattern).map((chunk, j) => mountains.includes(chunk)
        ? <button type="button" className={styles.mountainTag} key={key+"-m"+j} onClick={() => focusMountain(chunk)}>{chunk}</button>
        : chunk);
    };
    return value.split(/([【［[]\s*E\d+(?:\s*[,，、]\s*E\d+)*\s*[\]】］]|\bE\d+\b)/g)
      .map((part, i) => {
        if (i % 2 === 0) return mountainLinks(part, String(i));
        const ids = part.match(/E\d+/g) ?? [];
        if (!ids.every(id => byId.has(id))) return part;
        return <span key={i} className={styles.inline}>{ids.map(cite)}</span>;
      });
  }

  return <div className={styles.reader} role="region" aria-label="成果阅读" tabIndex={0}>
    <div className={styles.layout}>
      <article className={styles.article}>
        <header className={styles.heading}>
          <div className={styles.meta}>
            <strong><FileText size={15} aria-hidden/>{labels[frame.level]}</strong>
            <span>{mode}</span>
          </div>
          <h1>{review.title}</h1>
          <div className={styles.question}><span>原问题</span><p>{question}</p></div>
          {clarification && <div className={styles.question}><span>研究方向</span><p>{clarification}</p></div>}
          <p className={styles.lead}>{text(review.answer)}</p>
          {cited.length > 0 && <div className={styles.refs}>正文引用 {cited.map(cite)}</div>}
        </header>

        {review.sections.map((section, i) =>
          <section className={styles.section} key={i}>
            <h2><span aria-hidden>{String(i + 1).padStart(2, "0")}</span>
              {section.name.replace(/^\d{1,2}[.．、]\s*/, "")}</h2>
            <p>{text(section.text)}</p>
          </section>)}

        {review.gaps.length > 0 && <section className={styles.limits}>
          <h2>仍待核实</h2>
          <ul>{review.gaps.map((gap, i) => <li key={i}>{text(gap)}</li>)}</ul>
        </section>}

        <section className={styles.review}>
          <h2><ListChecks size={19} aria-hidden/>{plan ? "设计 PM 的取舍" : "为什么到此结束"}</h2>
          {extra && <>
            <p>{text(extra.reason)}</p>
            {extra.reframe && <dl className={styles.reframe}>
              <dt>起初关注</dt><dd>{text(extra.originalQuestion)}</dd>
              <dt>重新聚焦</dt><dd>{text(extra.reframe)}</dd>
            </dl>}
          </>}
          <p>{text(review.decision)}</p>
          {plan && <div className={styles.actions}>
            {extra && <button type="button" onClick={() => pick("check")}>查看补派理由<ChevronRight size={14}/></button>}
            <button type="button" onClick={() => pick(extra ? "again" : "check")}>
              {extra ? "查看终审" : "查看评审"}<ChevronRight size={14}/>
            </button>
          </div>}
        </section>

        {plan?.tasks.some((_, i) => papers[i]) && <section className={styles.papers}>
          <h2>角色交接稿</h2>
          {plan.tasks.map((task, i) => papers[i] && <button key={i} type="button" onClick={() => pick(i)}>
            <strong>{task.role}</strong>
            <span>{task.output}</span><ChevronRight size={15} aria-hidden/>
          </button>)}
        </section>}
      </article>

      <aside className={styles.notes} aria-label="研究依据与条件">
        <section>
          <h2><BookOpen size={17} aria-hidden/>本轮资料
            <span>{cited.length} 条引用 / {sources.length} 条资料</span>
          </h2>
          {trace.context.sourceNote && <p className={styles.empty}>{trace.context.sourceNote}</p>}
          {!sources.length && <p className={styles.empty}>本轮没有可核对的资料。</p>}
          {sources.length > 0 && !cited.length && <p className={styles.empty}>正文未引用下列资料。</p>}
          {ordered.map(s => {
            const open = expanded === s.id;
            const href = external(s.url);
            return <div key={s.id} className={styles.source} id={prefix + s.id} data-open={open}>
              <button type="button" className={styles.toggle} aria-expanded={open}
                aria-controls={prefix + "excerpt" + s.id}
                onClick={() => { setOpened(open ? null : s.id); setJumped(false); }}>
                <span className={styles.tag} data-cited={cited.includes(s.id)}>{s.id}</span>
                <span className={styles.sourceName}>
                  <small>{s.direction}{!cited.includes(s.id) && " · 未引用"}</small>
                  {s.title}
                </span>
                <ChevronDown size={15} aria-hidden/>
              </button>
              <div id={prefix + "excerpt" + s.id} hidden={!open} className={styles.excerpt}>
                <p>{s.excerpt}</p>
                <div className={styles.actions}>
                  {href && <a href={href} target="_blank" rel="noopener noreferrer">
                    {new URL(href).pathname==="/"?"机构首页 · 原文待核":"查看来源"}<ArrowUpRight size={14} aria-hidden/>
                  </a>}
                  {jumped && open && <button type="button" onClick={() => {
                    previous.current?.focus({ preventScroll: true });
                    previous.current?.scrollIntoView({ block: "center" });
                    setJumped(false);
                  }}><ArrowLeft size={13} aria-hidden/>回到引用</button>}
                </div>
              </div>
            </div>;
          })}
        </section>
        <section className={styles.method}>
          <h2>条件与方法</h2>
          <dl>
            {clarification && <><dt>补充条件</dt><dd>{clarification}</dd></>}
            <dt>采用方法</dt>
            <dd>{plan?.method || frame.methods.map(m => m.name).join("、")}</dd>
            <dt>结束条件</dt>
            <dd>{text(plan?.stop || frame.stop)}</dd>
          </dl>
          <div className={styles.actions}>
            <button type="button" onClick={() => pick("pm")}>查看 PM 判断<ChevronRight size={14}/></button>
          </div>
        </section>
      </aside>
    </div>
  </div>;
}
