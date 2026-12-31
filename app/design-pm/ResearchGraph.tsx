"use client";

import { useEffect, useEffectEvent, useMemo, useRef, useState, type PointerEvent } from "react";
import {
  ArrowUpRight, BookOpen, Check, FileCheck2, ListChecks, LoaderCircle, Maximize,
  Microscope, Minus, PenTool, Plus, ScanSearch, Split, Waypoints, type LucideIcon,
} from "lucide-react";
import { short, type Trace } from "@/src/design-pm/trace";
import type { NodeID, PickNode } from "./Workflow";
import s from "./ResearchGraph.module.css";

type Point = { x: number; y: number };
type View = Point & { scale: number };
type Tone = "ink" | "violet" | "teal" | "amber";
type Card = Point & {
  id: NodeID; tone: Tone; Icon: LucideIcon; label: string; title: string;
  text: string; height: number; busy?: boolean; status?: string;
};
type Edge = {
  from: NodeID; to: NodeID; label: string; path: string; anchor: Point;
  start: Point; end: Point; tone: Tone; moving?: boolean;
};

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const cardHeight = 174;
const pitch = 224;

// A plan names potential roles. Draw them only after a start or a delivered paper.
// Keep the original question intact even if the PM later changes the brief.
export function researchLayout(trace: Trace, width: number) {
  const { plan, context, running, papers, reviewing, extra, review, error } = trace;
  const { sources, frame } = context;
  const quick = short(context);
  const tasks = plan?.tasks ?? [];
  const original = extra ? tasks.slice(0, -1) : tasks;
  const depth: number[] = [];
  const used = new Set<number>();
  original.forEach(({ depends }) => {
    depends.forEach(i => used.add(i));
    depth.push(1 + Math.max(0, ...depends.map(i => depth[i])));
  });
  const last = Math.max(0, ...depth);
  const columns = quick ? 3 : last + (extra ? 4 : 2);
  const gap = clamp(Math.round(width * .058), 60, 100);
  const w = width < 760 ? 254 : clamp(Math.floor((width - 56 + gap) / columns) - gap, 222, 272);
  const step = w + gap;
  const nodes: Card[] = [];
  const links: { from: NodeID; to: NodeID; label: string }[] = [];
  const link = (from: NodeID, to: NodeID, label: string) => links.push({ from, to, label });
  function card(col: number, center: number, props: Omit<Card, "x" | "y" | "height">, height = cardHeight) {
    nodes.push({ ...props, x: col * step, y: center - height / 2, height });
  }

  const sourceCount = sources.length + " 条资料";
  const method = plan?.method || frame.methods.map(m => m.name).join(" · ");
  card(0, !quick && sources.length ? -38 : 0, {
    id: "pm", tone: "ink", Icon: Waypoints, label: "设计 PM · 核心问题",
    title: extra?.originalQuestion || plan?.question || context.clarification || context.question || frame.intent,
    text: method, status: frame.level,
  });
  if (quick) {
    if (sources.length || review) {
      card(1, 0, {
        id: "sources", tone: "violet", Icon: BookOpen, label: "直接核验",
        title: sources.length ? sources[0].title : "未找到匹配资料",
        text: sources[0]?.excerpt || frame.stop, status: sourceCount,
      });
      link("pm", "sources", "核验");
    }
  } else if (sources.length) {
    card(0, 94, {
      id: "sources", tone: "ink", Icon: BookOpen, label: sourceCount,
      title: [...new Set(sources.map(item => item.direction))].join("、"), text: "",
    }, 54);
    link("pm", "sources", "");
  }

  function work(i: number, col: number, y: number, added = false) {
    const task = tasks[i], paper = papers[i];
    const busy = running.includes(i) && !error;
    if (!busy && !paper) return;
    const Icon = { 研究: Microscope, 设计: PenTool, 评估: ScanSearch }[task.group];
    card(col, y, {
      id: i, Icon, busy, label: task.role,
      tone: added || task.group === "评估" ? "amber" : task.group === "设计" ? "teal" : "violet",
      title: task.output, text: paper?.text || task.job,
      status: paper ? "已交稿" : "执行中",
    });
    if (added) link("check", i, "补派");
    else if (task.depends.length) task.depends.forEach(from => link(from, i, "交接"));
    else link("pm", i, "分派");
  }

  if (!quick && plan) {
    for (let col = 1; col <= last; col++) {
      const row = depth.flatMap((n, i) => n === col ? [i] : []);
      row.forEach((i, j) => work(i, col, (j - (row.length - 1) / 2) * pitch));
    }
    if (reviewing || extra || review) {
      card(last + 1, extra ? 0 : -pitch / 2, {
        id: "check", Icon: extra ? Split : ListChecks, tone: extra ? "amber" : "ink",
        label: extra ? "PM 初审 · 补派" : "PM 评审",
        title: extra?.reframe ? "重新界定 · " + extra.reframe
          : extra ? "为什么需要补派？" : review ? "交付依据" : "核对交付条件",
        text: extra?.reason || review?.decision || plan.stop,
        busy: !!reviewing && !extra,
      });
      original.forEach((_, i) => { if (!used.has(i)) link(i, "check", "汇审"); });
    }
    if (extra) {
      const i = tasks.length - 1;
      work(i, last + 2, 0, true);
      if (reviewing || review) {
        card(last + 3, -pitch / 2, {
          id: "again", tone: "ink", Icon: ListChecks, label: "PM 终审",
          title: review ? "补交稿已复核" : "复核补交稿",
          text: review?.decision || extra.decision, busy: reviewing,
        });
        link(i, "again", "复核");
      }
    }
  }
  if (review) {
    card(quick ? 2 : columns - 1, quick ? 0 : pitch / 2, {
      id: "answer", tone: "teal", Icon: FileCheck2,
      label: quick ? "直接答复" : frame.level === "设计" ? "设计成果" : "研究结论",
      title: review.title, text: review.answer,
    });
    link(quick ? "sources" : extra ? "again" : "check", "answer", "交付");
  }

  const boxes = new Map(nodes.map(n => [n.id, n]));
  const connections = links.flatMap(({ from, to, label }) => {
    const a = boxes.get(from), b = boxes.get(to);
    return a && b ? [{ a, b, label }] : [];
  });
  // Bypass intermediate columns via a dedicated rail above the tallest branch.
  const rails = connections.filter(({ a, b }) => b.x - a.x > step).length;
  const top = Math.min(...nodes.map(n => n.y)) - (rails ? 22 + 24 * rails : 0);
  nodes.forEach(n => { n.y -= top; });
  let rail = 0;
  const edges: Edge[] = connections.map(({ a, b, label }) => {
    const vertical = a.x === b.x;
    const x = a.x + (vertical ? w / 2 : w), y = a.y + (vertical ? a.height : a.height / 2);
    const u = b.x + (vertical ? w / 2 : 0), v = b.y + (vertical ? 0 : b.height / 2);
    const mid = (x + u) / 2, bend = gap * .62;
    const anchor = { x: mid, y: (y + v) / 2 };
    let path = vertical ? "M" + x + " " + y + "V" + v
      : ["M", x, y, "C", x + bend, y, u - bend, v, u, v].join(" ");
    if (b.x - a.x > step) {
      anchor.y = 14 + rail++ * 24;
      const k = anchor.y;
      path = ["M", x, y, "C", x + bend, y, x + 12, k, x + gap, k,
        "H", u - gap, "C", u - 12, k, u - bend, v, u, v].join(" ");
    }
    return {
      from: a.id, to: b.id, label, path, anchor, start: { x, y }, end: { x: u, y: v },
      tone: b.tone === "ink" ? a.tone : b.tone, moving: b.busy,
    };
  });
  return {
    nodes, edges, w,
    width: Math.max(...nodes.map(n => n.x)) + w,
    height: Math.max(...nodes.map(n => n.y + n.height)),
  };
}

type Graph = ReturnType<typeof researchLayout>;

function Lines({ graph, active }: { graph: Graph; active: NodeID }) {
  return <svg className={s.lines} width={graph.width} height={graph.height} aria-hidden="true">
    {graph.edges.map(({ from, to, tone, path, start, end, anchor, label, moving }) => (
      <g key={from + "-" + to} data-tone={tone} data-flow={moving || undefined}
        data-emphasis={active === from || active === to || undefined}>
        <path d={path} />
        <circle cx={start.x} cy={start.y} r="2.7" />
        <circle cx={end.x} cy={end.y} r="3.3" />
        {label && <text x={anchor.x} y={anchor.y} dy=".35em">{label}</text>}
      </g>
    ))}
  </svg>;
}

function MapCard({ card, width, active, pick, reveal }: {
  card: Card; width: number; active: NodeID; pick: PickNode; reveal: (card: Card) => void;
}) {
  const { id, tone, x, y, height, Icon, label, title, text, busy, status } = card;
  return <button type="button" className={s.card} data-tone={tone} data-node={id}
    data-small={height < cardHeight || undefined} data-busy={busy || undefined}
    style={{ left: x, top: y, width, height }}
    aria-pressed={active === id} onClick={() => pick(id)} title={title}
    onFocus={e => { if (e.currentTarget.matches(":focus-visible")) reveal(card); }}>
    <span className={s.head}>
      <Icon aria-hidden="true" size={17} />
      <span>{label}</span>
      <small>
        {busy ? <LoaderCircle className={s.spin} size={14} aria-label="正在执行" />
          : typeof id === "number" ? <Check size={14} aria-hidden="true" />
          : !status ? <ArrowUpRight size={15} aria-hidden="true" /> : null}
        {status}
      </small>
    </span>
    <strong>{title}</strong>
    {text && <span className={s.excerpt} key={text}>{text}</span>}
  </button>;
}

function MiniMap({ graph, view, width, height, center }: {
  graph: Graph; view: View; width: number; height: number; center: (p: Point) => void;
}) {
  function move(event: PointerEvent<SVGSVGElement>) {
    const matrix = event.currentTarget.getScreenCTM();
    if (!matrix) return;
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    center({ x: clamp(p.x, 0, graph.width), y: clamp(p.y, 0, graph.height) });
  }
  const x = Math.max(0, -view.x / view.scale), y = Math.max(0, -view.y / view.scale);
  return <svg className={s.mini} viewBox={[-18, -18, graph.width + 36, graph.height + 36].join(" ")}
    role="img" aria-label="研究图谱缩略图，点击定位或在画布上用方向键平移"
    onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); move(e); }}
    onPointerMove={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) move(e); }}>
    {graph.edges.map(e => <path key={e.from + "-" + e.to} d={e.path} />)}
    {graph.nodes.map(n => <rect key={n.id} data-tone={n.tone}
      x={n.x} y={n.y} width={graph.w} height={n.height} rx={14} />)}
    <rect className={s.lens} x={x - 7} y={y - 7} rx={12}
      width={Math.min(graph.width, (width - view.x) / view.scale) - x + 14}
      height={Math.min(graph.height, (height - view.y) / view.scale) - y + 14} />
  </svg>;
}

export default function ResearchGraph({ trace, active, pick }: {
  trace: Trace; active: NodeID; pick: PickNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [manual, setManual] = useState<{ context: Trace["context"]; view: View }>();
  const pointers = useRef(new Map<number, Point>());
  const dragged = useRef(false);
  useEffect(() => {
    const el = root.current!;
    const resize = new ResizeObserver(([{ contentRect }]) => {
      setSize({ width: contentRect.width, height: contentRect.height });
    });
    resize.observe(el);
    return () => resize.disconnect();
  }, []);

  const width = size.width || 1240;
  const height = Math.max(100, (size.height || 570) - (width < 640 ? 64 : 74));
  const graph = useMemo(() => researchLayout(trace, width), [trace, width]);
  const fit = Math.min(1, (Math.max(96, width) - 40) / graph.width, (height - 32) / graph.height);
  const minimum = Math.min(fit, .4);
  const scale = trace.review && width >= 940 && fit >= .61 ? fit : Math.max(fit, width < 640 ? .95 : .89);
  const automatic = manual?.context !== trace.context;
  // Follow the newest column until the reader navigates on their own.
  // A narrow viewport opens at reading size. Only explicit Fit shrinks an entire long graph.
  function bounded(p: View) {
    const k = clamp(p.scale, minimum, 1.85);
    const margin = Math.min(80, width / 3, height / 3, graph.w * k / 2, graph.height * k / 2);
    return {
      x: clamp(p.x, margin - graph.width * k, width - margin),
      y: clamp(p.y, margin - graph.height * k, height - margin),
      scale: k,
    };
  }
  const view = automatic ? {
    scale,
    x: Math.min((width - graph.width * scale) / 2, width - graph.width * scale - 24),
    y: (height - graph.height * scale) / 2,
  } : bounded(manual.view);

  function navigate(p: View) {
    setManual({ context: trace.context, view: p });
  }
  function center(p: Point, k = view.scale) {
    navigate({ x: width / 2 - p.x * k, y: height / 2 - p.y * k, scale: k });
  }
  function fitAll() {
    center({ x: graph.width / 2, y: graph.height / 2 }, fit);
  }
  function zoom(k: number, origin = { x: width / 2, y: height / 2 }, target = origin) {
    const next = clamp(k, minimum, 1.85);
    navigate({
      x: target.x - (origin.x - view.x) * next / view.scale,
      y: target.y - (origin.y - view.y) * next / view.scale,
      scale: next,
    });
  }
  const wheel = useEffectEvent((event: WheelEvent) => {
    // Ordinary vertical scrolling still belongs to the page.
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      const bounds = root.current!.getBoundingClientRect();
      zoom(view.scale * Math.exp(-clamp(event.deltaY, -100, 100) * .003),
        { x: event.clientX - bounds.left, y: event.clientY - bounds.top });
    } else if (event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
      event.preventDefault();
      navigate({ ...view, x: view.x - (event.deltaX || event.deltaY) });
    }
  });
  useEffect(() => {
    const el = root.current!;
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);
  function reveal(card: Card) {
    const x = view.x + card.x * view.scale, y = view.y + card.y * view.scale;
    if (x < 8 || y < 8 || x + graph.w * view.scale > width - 8 || y + card.height * view.scale > height - 8)
      center({ x: card.x + graph.w / 2, y: card.y + card.height / 2 }, Math.min(view.scale, (width - 24) / graph.w));
  }
  function drag(e: PointerEvent<HTMLDivElement>) {
    const touches = pointers.current;
    const previous = touches.get(e.pointerId);
    if (!previous) return;
    const current = { x: e.clientX, y: e.clientY };
    const dx = current.x - previous.x, dy = current.y - previous.y;
    if (!dragged.current && Math.hypot(dx, dy) < 4) return;
    dragged.current = true;
    touches.set(e.pointerId, current);
    if (touches.size === 1) {
      navigate({ ...view, x: view.x + dx, y: view.y + dy });
    } else {
      const other = [...touches.values()].find(p => p !== current)!;
      const bounds = e.currentTarget.getBoundingClientRect();
      const distance = (p: Point) => Math.hypot(other.x - p.x, other.y - p.y);
      const mid = (p: Point) => ({
        x: (p.x + other.x) / 2 - bounds.left, y: (p.y + other.y) / 2 - bounds.top,
      });
      zoom(view.scale * distance(current) / Math.max(1, distance(previous)), mid(previous), mid(current));
    }
  }
  function end(e: PointerEvent<HTMLDivElement>) {
    pointers.current.delete(e.pointerId);
  }

  return <div className={s.root} ref={root} role="region" aria-label="研究协作图谱"
    onKeyDown={e => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      switch (e.key) {
        case "ArrowRight": navigate({ ...view, x: view.x - 100 }); break;
        case "ArrowLeft": navigate({ ...view, x: view.x + 100 }); break;
        case "ArrowDown": navigate({ ...view, y: view.y - 85 }); break;
        case "ArrowUp": navigate({ ...view, y: view.y + 85 }); break;
        case "+": case "=": zoom(view.scale * 1.2); break;
        case "-": zoom(view.scale / 1.2); break;
        case "0": fitAll(); break;
        default: return;
      }
      e.preventDefault();
    }}>
    <div className={s.surface} tabIndex={0} role="group"
      aria-label="拖动画布或用方向键平移，双指、Ctrl 加滚轮或加减键缩放。按 0 查看全图。选择节点查看详情。"
      onPointerDown={e => {
        if (e.button !== 0) return;
        if (!pointers.current.size) dragged.current = false;
        (e.target as Element).setPointerCapture(e.pointerId);
        pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }}
      onPointerMove={drag} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}
      onClickCapture={e => {
        if (dragged.current && e.detail) { e.preventDefault(); e.stopPropagation(); }
      }}>
      <div className={s.plane} data-auto={automatic || undefined}
        style={{ width: graph.width, height: graph.height, visibility: size.width ? "visible" : "hidden",
          transform: "translate(" + view.x + "px," + view.y + "px) scale(" + view.scale + ")" }}>
        <Lines graph={graph} active={active} />
        {graph.nodes.map(card => <MapCard key={card.id} card={card} width={graph.w}
          active={active} pick={pick} reveal={reveal} />)}
      </div>
    </div>
    <div className={s.controls} role="group" aria-label="图谱缩放">
      <button type="button" aria-label="缩小" title="缩小 (-)" disabled={view.scale <= minimum}
        onClick={() => zoom(view.scale / 1.2)}><Minus /></button>
      <button type="button" aria-label="恢复原始大小" title="恢复原始大小"
        onClick={() => zoom(1)}>{Math.round(view.scale * 100)}%</button>
      <button type="button" aria-label="放大" title="放大 (+) · Ctrl + 滚轮缩放" disabled={view.scale >= 1.85}
        onClick={() => zoom(view.scale * 1.2)}><Plus /></button>
      <button type="button" aria-label="适应画布" title="适应画布 (0)" onClick={fitAll}><Maximize /></button>
    </div>
    <MiniMap graph={graph} view={view} width={width} height={height} center={center} />
  </div>;
}
