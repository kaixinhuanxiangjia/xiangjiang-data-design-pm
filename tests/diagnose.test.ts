import { beforeEach, describe, expect, it, vi } from "vitest";
import { diagnosePM, isFastFactQuery } from "@/src/design-pm/diagnose";
import { complete } from "@/src/agent-studio/model-service";

vi.mock("@/src/agent-studio/model-service", () => ({
  complete: vi.fn(),
}));

const model = {
  endpoint: "https://api.deepseek.com",
  model: "deepseek-chat",
  key: "unit-test-key",
} as const;

describe("设计 PM 诊断器", () => {
  beforeEach(() => vi.clearAllMocks());

  it("只把极明确的单一事实查询送进快速通道", async () => {
    expect(isFastFactQuery("岳麓山海拔多高？")).toBe(true);
    expect(isFastFactQuery("岳麓山如何和湖南大学更深的融合？")).toBe(false);
    const result = await diagnosePM({ question: "岳麓山海拔多高？", places: ["岳麓山"] });
    expect(result.fastFactOnly).toBe(true);
    expect(result.needsClarification).toBe(false);
    expect(complete).not.toHaveBeenCalled();
  });

  it("没有模型配置时仍返回三个可执行切口和方法组合", async () => {
    const result = await diagnosePM({ question: "岳麓山如何和湖南大学更深的融合？", places: ["岳麓山"] });
    expect(result.fastFactOnly).toBe(false);
    expect(result.directions).toHaveLength(3);
    expect(new Set(result.directions.map((item) => item.id)).size).toBe(3);
    expect(result.methodDecision.methods.length).toBeGreaterThanOrEqual(2);
    expect(result.context.spatial).toHaveLength(1);
    expect(result.fallbackUsed).toBe(true);
    expect(JSON.stringify(result.context.spatial)).not.toContain("walkMinutesReference");
  });

  it("研究问题会调用一次诊断模型并校验结构化输出", async () => {
    vi.mocked(complete).mockResolvedValue({
      answer: JSON.stringify({
        userIntent: "建立校园与山体之间的日常公共联系",
        coreTensionAndAssumptions: "景区客流和校园日常流线在同一空间相遇",
        needsClarification: true,
        clarifyQuestion: "优先解决师生日常使用，还是优先转化游客文化体验？",
        directions: [
          { id: "daily", label: "日常流线", rationale: "从日常路线切入", reframedGoal: "改善师生与山体的日常联系" },
          { id: "heritage", label: "文脉机制", rationale: "从书院文脉切入", reframedGoal: "把会讲转为公共机制" },
          { id: "service", label: "服务试点", rationale: "从一段旅程验证", reframedGoal: "完成一个可观察的服务试点" },
        ],
        methodDecision: {
          methods: ["discover", "service", "prototype"],
          whySelected: "分别界定问题、设计服务并快速验证",
          researchPath: "资料核验到节点试点",
          depth: "空间与服务系统设计",
          stopCriteria: "节点有证据和反馈指标",
        },
      }),
      tokens: undefined,
    });
    const result = await diagnosePM({ question: "岳麓山如何和湖南大学更深的融合？", places: ["岳麓山"], personal: model });
    expect(complete).toHaveBeenCalledTimes(1);
    expect(result.modelUsed).toBe("deepseek-chat");
    expect(result.fallbackUsed).toBe(false);
    expect(result.methodDecision.methods).toEqual(["discover", "service", "prototype"]);
    expect(Array.from(result.clarifyQuestion).length).toBeLessThanOrEqual(65);
    expect(result.clarifyQuestion).toContain("岳麓山");
    expect(result.clarifyQuestion.endsWith("可以吗？")).toBe(true);
    const systemPrompt = vi.mocked(complete).mock.calls[0]?.[1] ?? "";
    const userPrompt = vi.mocked(complete).mock.calls[0]?.[2] ?? "";
    expect(systemPrompt).toContain("coreTensionAndAssumptions");
    expect(systemPrompt).toContain("reframedGoal");
    expect(userPrompt).toContain("spatialSummaries");
    expect(userPrompt).not.toContain("elevationMeanMeters");
  });

  it("保留 66–88 字且带真实地标的模型追问", async () => {
    const clarifyQuestion = "岳麓山核心矛盾在东方红广场—岳麓书院—爱晚亭游客流线与湖南大学师生日常交错并在高峰时段反复挤压，我们优先从山脚共享分流机制切入可以吗？";
    expect(Array.from(clarifyQuestion).length).toBeGreaterThan(65);
    vi.mocked(complete).mockResolvedValue({
      answer: JSON.stringify({
        userIntent: "建立校园与山体之间的日常公共联系",
        coreTensionAndAssumptions: "游客流线与校园日常交错",
        needsClarification: true,
        clarifyQuestion,
        directions: [
          { id: "daily", label: "日常流线", rationale: "从日常路线切入", reframedGoal: "改善师生与山体的日常联系" },
          { id: "heritage", label: "文脉机制", rationale: "从书院文脉切入", reframedGoal: "把会讲转为公共机制" },
          { id: "service", label: "服务试点", rationale: "从一段旅程验证", reframedGoal: "完成一个可观察的服务试点" },
        ],
        methodDecision: {
          methods: ["discover", "service", "prototype"],
          whySelected: "分别界定问题、设计服务并快速验证",
          researchPath: "资料核验到节点试点",
          depth: "空间与服务系统设计",
          stopCriteria: "节点有证据和反馈指标",
        },
      }),
      tokens: undefined,
    });
    const result = await diagnosePM({ question: "岳麓山如何和湖南大学更深的融合？", places: ["岳麓山"], personal: model });
    expect(result.fallbackUsed).toBe(false);
    expect(result.clarifyQuestion).toBe(clarifyQuestion.normalize("NFKC"));
  });

  it("模型返回不合规 JSON 时明确标记本地回退", async () => {
    vi.mocked(complete).mockResolvedValue({ answer: "{\"directions\": []}", tokens: undefined });
    const result = await diagnosePM({ question: "岳麓山如何和湖南大学更深的融合？", places: ["岳麓山"], personal: model });
    expect(result.fallbackUsed).toBe(true);
    expect(result.modelUsed).toBe("fallback-local-diagnosis");
  });
});
