import { useEffect, useRef, type ReactNode } from "react";
import { ArrowDown, Check, FileText, GitFork, ListChecks, LoaderCircle, Microscope, PenTool, ScanSearch, Split, Waypoints } from "lucide-react";
import { short, type Trace } from "@/src/design-pm/trace";

export type NodeID = number | "pm" | "check" | "again" | "answer" | "sources";
export type PickNode = (id: NodeID) => void;

function links(tasks: NonNullable<Trace["plan"]>["tasks"]) {
  const rows: number[][] = [];
  const depth: number[] = [];
  const used = new Set<number>();
  tasks.forEach(({ depends }, i) => {
    depends.forEach(d => used.add(d));
    const rank = depends.length ? 1 + Math.max(...depends.map(d => depth[d])) : 0;
    depth.push(rank);
    (rows[rank] ??= []).push(i);
  });
  return { rows, leaves: tasks.map((_, i) => i).filter(i => !used.has(i)) };
}

// Connect the actual DOM boxes. Recompute after a column or a label wraps.
function useEdges() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const svg = root.querySelector("svg[data-links]")!;
    function draw() {
      if (!root) return;
      const origin = root.getBoundingClientRect();
      const lines: SVGPathElement[] = [];
      for (const box of root.querySelectorAll<HTMLElement>("[data-from]")) {
        const to = box.getBoundingClientRect();
        for (const key of box.dataset.from!.split(",")) {
          const from = root.querySelector('[data-node="' + key + '"]')?.getBoundingClientRect();
          if (!from) continue;
          const x1 = from.left + from.width / 2 - origin.left;
          const y1 = from.bottom - origin.top;
          const x2 = to.left + to.width / 2 - origin.left;
          const y2 = to.top - origin.top;
          const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
          const middle = (y1 + y2) / 2;
          // A dependency can skip an entire row. Route it outside the cards.
          const edge = x1 < origin.width / 2 ? 5 : origin.width - 5;
          const turn = y2 - y1 > 72
            ? " V " + (y1 + 11) + " H " + edge + " V " + (y2 - 11)
            : " V " + middle;
          path.setAttribute("d", "M " + x1 + " " + y1 + turn + " H " + x2 + " V " + y2 +
            " m -3 -4 l 3 4 3 -4");
          lines.push(path);
        }
      }
      svg.replaceChildren(...lines);
    }
    const watch = new ResizeObserver(draw);
    watch.observe(root);
    root.querySelectorAll("[data-node]").forEach(n => watch.observe(n));
    draw();
    return () => watch.disconnect();
  });
  return ref;
}

export default function Workflow({ trace, active, pick }: {
  trace: Trace; active: NodeID; pick: PickNode;
}) {
  const ref = useEdges();
  const { context, plan, review, reviewing, extra, running, papers, error } = trace;
  const quick = short(context);
  const tasks = plan?.tasks ?? [];
  const { rows, leaves } = links(extra ? tasks.slice(0, -1) : tasks);
  function node(id: NodeID, icon: ReactNode, title: string, desc: string, from: NodeID[],
                ready: boolean, doing = false, group?: string) {
    return <button key={id} type="button" className="pm-node"
      data-node={id} data-from={from.length ? from.join(",") : undefined}
      data-group={group} data-busy={doing || undefined} aria-pressed={active === id}
      onClick={() => pick(id)}>
      <span className="pm-symbol">{icon}</span>
      <span className="pm-nodeText"><strong>{title}</strong><small>{desc}</small></span>
      {ready ? <Check className="pm-ok" size={15} aria-label="已完成"/> :
        doing ? <LoaderCircle className="pm-spin" size={16} aria-label="正在执行"/> : null}
    </button>;
  }
  function task(i: number, after?: NodeID) {
    const t = tasks[i];
    const Icon = { "研究": Microscope, "设计": PenTool, "评估": ScanSearch }[t.group];
    return node(i, <Icon/>, t.role, t.output, after ? [after] : t.depends.length ? t.depends : ["pm"],
      Boolean(papers[i]), running.includes(i), t.group);
  }

  return <div ref={ref} className="pm-flow">
    <svg data-links="" aria-hidden="true"/>
    {node("pm", <Waypoints/>, "设计 PM", quick ? "判断时效与范围" : "重构问题 · 选择方法", [],
      !!plan || quick, !plan && !quick && !error)}
    {quick ? node("sources", <ListChecks/>, "直接核验", context.sources.length + " 条资料 · 无需派工",
      ["pm"], !!review, !review && !error) : <>
      {rows.map((indexes, i) => <div key={i} className="pm-lane">
        {indexes.map(index => task(index))}
      </div>)}
      {plan && node("check", extra ? <Split/> : <ListChecks/>, extra ? "PM 复审 · 补派" : "PM 复审",
        extra ? "发现判断缺口" : "核对结束条件", leaves, !!review || !!extra, !!reviewing && !extra, extra ? "补派" : undefined)}
      {extra && task(tasks.length - 1, "check")}
      {extra && node("again", <GitFork/>, "PM 终审", "复核补交稿", [tasks.length - 1], !!review, !!reviewing)}
    </>}
    {(plan || quick) && node("answer", <FileText/>, quick ? "答复并结束" : "最终成果",
      review ? review.title : error ? "本轮未完成" : "等待交付",
      [quick ? "sources" : extra ? "again" : "check"], !!review)}
  </div>;
}

export function RoutePreview({ trace }: {trace: Trace}) {
  const { frame, sources } = trace.context;
  return <div className="pm-preview">
    <small>设计 PM · 初步判断</small>
    <h3>{frame.intent}</h3>
    <p>{frame.assumption}</p>
    <ArrowDown size={17}/>
    <small>选用方法</small>
    {frame.methods.map(m => <div key={m.name}><strong>{m.name}</strong><p>{m.why}</p></div>)}
    <ArrowDown size={17}/>
    <small>何时停下</small>
    <p>{frame.stop}</p>
    <div className="pm-rule">{short(trace.context) ? sources.length
      ? "只需核对资料，最多调用一次模型。" : "没有可核对的依据时，直接说明缺口。"
      : "实时运行时，PM 会根据问题和材料组建 AI 团队。"}</div>
  </div>;
}
