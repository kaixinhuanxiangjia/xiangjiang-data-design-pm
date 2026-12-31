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
      for (const m of f.methods)
        expect(methods.find((item) => item.name === m.name)).toMatchObject(m);
    }
  });

  it("开放命题允许收窄或探索，补充后不再重复询问", () => {
    const q = "2035 年，岳麓山怎样与湘江建立更紧密的联系？";
    const original = frame(q);
    expect(original.level).toBe("设计");
    expect(original.ask).toContain("山与江");
    expect(original.choices).toHaveLength(1);
    expect(original.choices[0]).toContain("居民");
    expect(frame(q, "只看现状和资料缺口").level).toBe("现状");
    expect(frame(q, "由 AI 先找机会").level).toBe("研究");
    const focus = "优先照顾步行不便的居民，也让访客读懂渡江登山的记忆。";
    const answer = frame(q, focus);
    expect(answer.ask).toBeUndefined();
    expect(answer.goal).toContain(focus);
    expect(answer.directions.map(d => d.id)).toEqual(expect.arrayContaining(["resources", "feedback", "connectivity"]));
    expect(answer.methods.map(m => m.name)).toEqual(expect.arrayContaining(["系统性设计", "用户旅程地图", "未来情景推演"]));
  });

  it("同一山江设计任务，有明确受众时直接安排，省略目标时只确认一次", () => {
    const explicit = frame("面向 2035 年，如何重新建立岳麓山与湘江之间的空间联系，使其更好地服务于长沙市民的日常生活？");
    expect(explicit.level).toBe("设计");
    expect(explicit.ask).toBeUndefined();
    expect(explicit.choices).toEqual([]);
    expect(explicit.directions.map(d => d.id)).toEqual(["connectivity", "feedback", "audit", "gaps"]);
    expect(frame("在江边新建观景平台是否可行？").directions.map(d => d.id)).toContain("constraints");
    const open = frame("2035 年，如何重新建立岳麓山与湘江的联系？");
    expect(open.level).toBe("设计");
    expect(open.ask).toContain("山与江");
    expect(open.choices).toHaveLength(1);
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

  it.each([
    ["帮我看看岳麓山", "现状"],
    ["怎样增强岳麓山与湘江的联系？", "设计"],
    ["如何改造秀峰山？", "设计"],
    ["黑麋峰村秋冬办音乐节，能让村民多挣到钱吗？", "研究"],
  ])("只核对一个判断，肯定回答后继续：%s", (question, expected) => {
    const { ask, choices } = frame(question);
    expect(ask).toMatch(/^[^？?]+吗？$/);
    expect(choices).toHaveLength(1);
    expect(choices[0]).not.toMatch(/[？?]/);
    const next = frame(question, choices[0]);
    expect(next.ask).toBeUndefined();
    expect(next.choices).toEqual([]);
    expect(next.level).toBe(expected);
  });

  it.each([
    ["只要岳麓山的现状，不用设计方案。", "现状"],
    ["岳麓山不是要做活动，我想只看现状。", "现状"],
    ["岳麓山的接驳线是不是已经开通了？", "事实"],
    ["要不要在书堂山办音乐节？请直接研究。", "研究"],
    ["音乐节让黑麋峰村务工家庭的净收入增加了吗？", "研究"],
    ["为附近老人设计适合轮椅上下车的接驳服务。", "设计"],
    ["给附近居民设计一个音乐节。", "设计"],
    ["设计一个适合亲子家庭的游览方案。", "设计"],
    ["比较岳麓山和大王山的游客满意度。", "研究"],
  ])("目标清楚时直接处理：%s", (question, level) => {
    const f = frame(question);
    expect(f.level).toBe(level);
    expect(f.ask).toBeUndefined();
    expect(f.choices).toEqual([]);
  });

  it("一句修正可改变任务深度、对象和判断口径", () => {
    const q = "2035 年，岳麓山怎样与湘江建立更紧密的联系？";
    expect(frame(q, "不是要做设计，只想知道现状").level).toBe("现状");
    expect(frame(q, "只要现状").methods.map(m => m.name)).toEqual(["现状盘点", "来源核验"]);
    const culture = frame(q, "不是居民通行，而是为游客设计古渡导览。");
    expect(culture.ask).toBeUndefined();
    expect(culture.level).toBe("设计");
    expect(culture.goal).toContain("岳麓山");
    expect(culture.goal).toContain("古渡导览");
    expect(culture.goal).not.toContain("居民通行");
    const ecology = frame("黑麋峰村办音乐节能让村民多挣钱吗？", "不是看收入，是评估生态影响。");
    expect(ecology.level).toBe("研究");
    expect(ecology.directions.map(d => d.id)).not.toContain("valuation");
    expect(ecology.directions.map(d => d.id)).toContain("constraints");
    expect(ecology.intent).not.toContain("增收");
  });
});

describe("设计方法库", () => {
  it("每一项都有出处、适用情形、步骤、交付物与停止条件", () => {
    expect(methods.length).toBeGreaterThanOrEqual(25);
    expect(methods.length).toBeLessThanOrEqual(30);
    expect(new Set(methods.map(m => m.name)).size).toBe(methods.length);
    expect(new Set(methods.map(m => m.group))).toContain("社会创新");
    for (const m of methods) {
      expect(m.source).toMatch(/.+《.+》/);
      for (const value of [m.why, m.how, m.output, m.stop])
        expect(value.trim().length, m.name).toBeGreaterThan(5);
    }
  });
  it.each([
    ["用访谈分析居民最在意的事。", "主题分析"],
    ["为什么社区老人的活动参与率低？", "COM-B 行为模型"],
    ["如何改善轮椅使用者从车站到山脚的体验？", "包容性设计"],
    ["分析社区现有的技能和互助组织。", "社区资产地图（ABCD）"],
    ["为村民设计一次参与式共创工作坊。", "参与式共创"],
    ["怎样把社区试点扩大到其他村？", "社会创新螺旋"],
    ["音乐节能否带来长期的社会效益？", "变革理论"],
    ["评估滨江公共空间的共管规则。", "公共池塘资源治理"],
    ["为山脚公益服务站设计商业模式。", "商业模式画布"],
    ["倒推到 2035 年的分阶段路线图。", "未来逆推法"],
    ["做一份历史导览的分镜脚本。", "故事板"],
    ["用双钻模型给岳麓山设计一个活动。", "双钻模型"],
    ["检查山脚公交接驳方案有哪些失败风险。", "事前验尸法"],
  ])("仅选一至三项相关方法：%s", (question, name) => {
    const selected = frame(question).methods.map(m => m.name);
    expect(selected).toContain(name);
    expect(selected.length).toBeLessThanOrEqual(3);
    expect(new Set(selected).size).toBe(selected.length);
  });
});
