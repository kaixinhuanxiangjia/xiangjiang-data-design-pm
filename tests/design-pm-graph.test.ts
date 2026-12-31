import { describe, expect, it } from "vitest";
import { examples } from "@/src/design-pm/examples";
import { frame } from "@/src/design-pm/frame";
import { advance, begin } from "@/src/design-pm/trace";
import { researchLayout } from "@/app/design-pm/ResearchGraph";

function initial(i: number) {
  const { question, clarification, sources } = examples[i];
  return begin({ question, clarification, sources, frame: frame(question, clarification) });
}

describe("design PM research graph", () => {
  it("only draws real starts, papers and reviews, keeping the two handoffs distinct", () => {
    const { plan, papers } = examples[0];
    let state = advance(initial(0), { type: "plan", plan });
    const nodes = () => researchLayout(state, 1280).nodes;
    expect(nodes().map(n => n.id)).toEqual(["pm", "sources"]);
    for (const index of [0, 1]) {
      state = advance(state, { type: "start", index });
      expect(nodes().find(n => n.id === index)?.busy).toBe(true);
      state = advance(state, { type: "paper", index, paper: papers[index] });
      expect(nodes().find(n => n.id === index)?.text).toBe(papers[index].text);
    }
    expect(nodes().map(n => n.id)).not.toContain(2);
    state = advance(state, { type: "start", index: 2 });
    const graph = researchLayout(state, 1280);
    expect(graph.edges.filter(e => e.to === 2).map(e => e.from)).toEqual([0, 1]);
    expect(graph.edges.filter(e => e.to === 2).every(e => e.moving)).toBe(true);
    expect(nodes().some(n => n.id === "check")).toBe(false);
    state = advance(state, { type: "paper", index: 2, paper: papers[2] });
    state = advance(state, { type: "reviewing" });
    expect(nodes().find(n => n.id === "check")?.busy).toBe(true);
    expect(nodes().some(n => n.id === "answer")).toBe(false);
  });

  it("shows the direct answer without inventing a plan, assignments or a PM review", () => {
    const state = advance(initial(1), { type: "done", review: examples[1].review });
    const graph = researchLayout(state, 380);
    expect(graph.nodes.map(n => n.id)).toEqual(["pm", "sources", "answer"]);
    expect(graph.nodes.at(-1)?.text).toBe(examples[1].review.answer);
  });

  it("routes long dependencies above intermediate cards", () => {
    const { plan, papers } = examples[0];
    const tasks = plan.tasks.map((task, i) => i === 1 ? { ...task, depends: [0] } : task);
    const graph = researchLayout({
      ...initial(0), plan: { ...plan, tasks }, papers: Object.fromEntries(papers.entries()),
    }, 1024);
    const shortcut = graph.edges.find(e => e.from === 0 && e.to === 2);
    expect(shortcut!.anchor.y).toBeLessThan(Math.min(...graph.nodes.map(n => n.y)));
  });

  it("preserves the original question and separates reframe, follow-up, final review and answer", () => {
    const { plan, papers, extra, review } = examples[2];
    const reframe = "哪种情形才构成家庭净增收？";
    let state = advance({ ...initial(2), plan, papers: Object.fromEntries(papers.entries()) },
      { type: "dispatch", ...extra!, reframe });
    const first = researchLayout(state, 1200);
    expect(first.nodes[0].title).toBe(plan.question);
    expect(first.nodes.find(n => n.id === "check")?.title).toContain(reframe);
    expect(first.nodes.find(n => n.id === "check")?.text).toBe(extra!.reason);
    expect(first.nodes.some(n => n.id === 2 || n.id === "again")).toBe(false);
    state = advance(state, { type: "paper", index: 2, paper: extra!.paper });
    state = advance(state, { type: "done", review });
    for (const width of [320, 380, 1000, 1440]) {
      const { nodes, edges, w } = researchLayout(state, width);
      expect(edges.slice(-3).map(e => [e.from, e.to])).toEqual([
        ["check", 2], [2, "again"], ["again", "answer"],
      ]);
      nodes.forEach((n, i) => {
        for (const m of nodes.slice(0, i)) {
          expect(Math.abs(m.x - n.x) >= w || n.y >= m.y + m.height || m.y >= n.y + n.height).toBe(true);
        }
      });
    }
  });
});
