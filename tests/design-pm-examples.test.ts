import { describe, expect, it } from "vitest";
import { frame } from "@/src/design-pm/frame";
import { examples } from "@/src/design-pm/examples";

describe("local design PM demonstrations", () => {
  it("keeps the evidence, task dependencies and paper handoffs consistent", () => {
    expect(examples.map((e) => e.id)).toEqual(["yuelu", "xiufeng", "heimifeng"]);
    for (const e of examples) {
      const ids = e.sources.map((s) => s.id);
      expect(ids).toEqual(e.sources.map((_, i) => "E" + (i + 1)));
      for (const s of e.sources) {
        expect(new URL(s.url).protocol).toMatch(/^https?:$/);
        expect(s.excerpt).toBeTruthy();
      }
      const tasks = e.extra ? [...e.plan.tasks, e.extra.task] : e.plan.tasks;
      const papers = e.extra ? [...e.papers, e.extra.paper] : e.papers;
      expect(tasks).toHaveLength(papers.length);
      tasks.forEach(({ depends }, i) => {
        expect(depends.every((n) => Number.isInteger(n) && n >= 0 && n < i)).toBe(true);
      });
      for (const item of [...papers, e.review]) {
        expect(item.cites.length).toBeGreaterThan(0);
        expect(item.cites.every((id) => ids.includes(id))).toBe(true);
      }
    }
  });

  it("matches live routing for the same three questions", () => {
    const routes = examples.map((e) => frame(e.question));
    expect(routes.map((r) => r.level)).toEqual(["设计", "事实", "研究"]);
    expect(routes.map((r) => Boolean(r.ask))).toEqual([true, false, true]);
    for (const e of examples) {
      const clarified = frame(e.question, e.clarification);
      expect(clarified.ask).toBeUndefined();
      const named = clarified.directions.map((d) => d.name);
      expect(e.sources.every((s) => named.includes(s.direction))).toBe(true);
    }
  });

  it("shows different outcomes for parallel design, direct answers and a PM-initiated follow-up", () => {
    const [yuelu, xiufeng, heimifeng] = examples;
    expect(yuelu.plan.tasks.map(({ depends }) => depends)).toEqual([[], [], [0, 1]]);
    expect(xiufeng.plan.tasks).toHaveLength(0);
    expect(xiufeng.review.answer).toContain("无法判断");
    expect(heimifeng.extra?.task.depends).toEqual([0, 1]);
    expect(heimifeng.extra?.paper.text).toContain("模拟");
    expect(heimifeng.review.answer).toContain("无法证明");
  });
});
