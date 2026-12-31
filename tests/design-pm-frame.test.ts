import { describe, expect, it } from "vitest";
import { acceptance } from "../src/atlas/acceptance";
import { frame, methods } from "../src/design-pm/frame";
import { agents } from "../src/agent-studio/training";

describe("PM 前置判断", () => {
  it.each([
    ["岳麓山有多高？", "事实", "resources"],
    ["岳麓山在哪里？", "事实", "resources"],
    ["从公交站如何到鹅羊山入口？", "事实", "connectivity"],
    ["黑麋峰古道有多少级台阶？", "事实", "connectivity"],
    ["秀峰山社区养老服务站的唱歌课现在还能参加吗？", "事实", "feedback"],
    ["岳麓山目前有哪些公交路线？", "现状", "connectivity"],
    ["岳麓山的交通现在怎么样？", "现状", "connectivity"],
    ["岳麓山已有的生态保护约束有哪些？", "现状", "constraints"],
  ])("限定检索深度：%s", (question, level, direction) => {
    const f = frame(question);
    expect(f.level).toBe(level);
    expect(f.ask).toBeUndefined();
    expect(f.choices).toEqual([]);
    expect(f.directions.map((d) => d.id)).toContain(direction);
    expect(f.directions.length).toBeLessThanOrEqual(2);
    expect(f.stop).not.toEqual("");
  });

  it("复用原有题库与方向，区分清单和研究", () => {
    const ids = agents.map(([id]) => String(id));
    for (const item of acceptance) {
      const f = frame(item.question);
      expect(f.level, item.question).toBe(item.kind === "事实" ? "现状" : "研究");
      expect(f.directions.length).toBeGreaterThan(0);
      for (const d of f.directions) expect(ids).toContain(d.id);
      for (const m of f.methods) expect(methods).toContainEqual(m);
    }
  });

  it("开放命题允许收窄或探索，补充后不再重复询问", () => {
    const q = "2035 年，岳麓山怎样与湘江建立更紧密的联系？";
    const original = frame(q);
    expect(original.level).toBe("设计");
    expect(original.ask).toContain("山与江");
    expect(original.choices).toHaveLength(4);
    expect(frame(q, "只看现状和资料缺口").level).toBe("现状");
    expect(frame(q, "由 AI 先找机会").level).toBe("研究");
    const focus = "优先照顾步行不便的居民，也让访客读懂渡江登山的记忆。";
    const answer = frame(q, focus);
    expect(answer.ask).toBeUndefined();
    expect(answer.goal).toContain(focus);
    expect(answer.directions.map(d => d.id)).toEqual(expect.arrayContaining(["resources", "feedback", "connectivity"]));
    expect(answer.methods.map(m => m.name)).toEqual(expect.arrayContaining(["系统性设计", "用户旅程地图", "未来情景推演"]));
  });

  it("按决策目标选择方法，避免先入为主", () => {
    const q = "黑麋峰村秋冬办音乐节，能让村民多挣到钱吗？";
    const f = frame(q, "看本村务工家庭多拿到的净收入，不用游客数代替。");
    expect(f.level).toBe("研究");
    expect(f.ask).toBeUndefined();
    expect(f.directions.map(d => d.id)).toContain("valuation");
    expect(f.methods.map(m => m.name)).toContain("反例检验");
    expect(frame("如何设计一套老年人接驳服务？").methods.map(m => m.name)).toContain("服务设计 · 服务蓝图");
    expect(frame("为什么岳麓山东门周末拥堵？").goal).toContain("先检验");
    expect(frame("大王山哪里适合设置补给站？").methods[0].name).toContain("多准则");
  });

  it("对模糊委托先询问，对明确要求自行探索的问题直接研究", () => {
    expect(frame("帮我看看岳麓山").ask).toBeTruthy();
    expect(frame("我不知道研究什么，请帮我先探索").ask).toBeUndefined();
    expect(frame("我不知道研究什么，请帮我先探索").level).toBe("研究");
  });
});
