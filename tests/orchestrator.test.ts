import { describe, expect, it } from "vitest";
import { buildOrchestrationPlan, reflectAndReview, runOrchestration } from "@/src/design-pm/orchestrator";

describe("设计 PM 动态编排", () => {
  it("按问题生成研究、设计、评估三类 DAG", () => {
    const plan = buildOrchestrationPlan({ question: "岳麓山如何和湖南大学更深融合？", mountains: ["岳麓山"] });
    expect(plan.tasks.length).toBeGreaterThanOrEqual(3);
    expect(plan.tasks.length).toBeLessThanOrEqual(6);
    expect(new Set(plan.tasks.map((task) => task.group))).toEqual(new Set(["研究", "设计", "评估"]));
    for (const task of plan.tasks) {
      expect(task.tools.length).toBeGreaterThan(0);
      expect(task.dependsOn.every((id) => plan.tasks.some((candidate) => candidate.id === id))).toBe(true);
    }
  });

  it("执行真实工具并输出空间锚点和工具事件", async () => {
    const run = await runOrchestration({ question: "岳麓山如何和湖南大学更深融合？", mountains: ["岳麓山"], maxRounds: 1 });
    expect(run.events.some((event) => event.type === "tool_called" && event.tool === "spatial_gis")).toBe(true);
    expect(run.events.some((event) => event.type === "tool_result" && event.count > 0)).toBe(true);
    const design = run.report.results.find((result) => result.task.group === "设计");
    expect(design?.spatialLayout?.nodes.length).toBeGreaterThanOrEqual(2);
    expect(design?.spatialLayout?.nodes[0].coordinates[0]).toBeGreaterThan(112.7);
    expect(design?.spatialLayout?.nodes[0].tileAt).toHaveLength(2);
  });

  it("支持继续研究和重构问题的返回调度", () => {
    expect(reflectAndReview([], { question: "哪座山适合开演唱会？" }).decision).toBe("continue_research");
    expect(reflectAndReview([], { question: "岳麓山高强度开发", forceReflection: "reframe_problem" }).decision).toBe("reframe_problem");
    expect(reflectAndReview([], { question: "岳麓山高强度开发", forceReflection: "complete_task" }).decision).toBe("complete_task");
  });
});
