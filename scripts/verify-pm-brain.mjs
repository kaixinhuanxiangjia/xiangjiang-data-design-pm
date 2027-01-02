import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { configureSystemProxy } from "../src/agent-studio/proxy.ts";
import { diagnosePM } from "../src/design-pm/diagnose.ts";
import { executePM } from "../src/design-pm/orchestrator.ts";

const here = process.cwd();
const envFiles = [
  path.join(here, ".env.local"),
  path.resolve(here, "..", "xiangjiang-data", ".env.local"),
];

async function loadEnv() {
  for (const file of envFiles) {
    try {
      const text = await readFile(file, "utf8");
      for (const line of text.split(/\r?\n/)) {
        const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
        if (!match || process.env[match[1]]) continue;
        process.env[match[1]] = match[2].replace(/^['"]|['"]$/g, "");
      }
      return file;
    } catch {
      // Try the next documented location.
    }
  }
  return "";
}

function personalFromEnv() {
  const key = process.env.LLM_API_KEY?.trim();
  if (!key) throw new Error("未找到 LLM_API_KEY，请在相邻 xiangjiang-data/.env.local 配置后再运行");
  const configuredModel = process.env.LLM_MODEL?.trim();
  return {
    endpoint: (process.env.LLM_BASE_URL || "https://api.deepseek.com").replace(/\/$/, ""),
    model: configuredModel && configuredModel !== "deepseek-flash" ? configuredModel : "deepseek-chat",
    key,
    options: { maxTokens: 2200, timeout: 120, thinking: "disabled" },
  };
}

async function runCase({ file, question, places, requireReflection = false }) {
  const personal = personalFromEnv();
  const signal = AbortSignal.timeout(12 * 60 * 1000);
  const diagnosis = await diagnosePM({ question, places, role: "设计研究", personal, signal });
  if (diagnosis.fallbackUsed === true) {
    throw new Error(`[verify] ${file} 诊断使用了本地 fallback，拒绝把它当成真实模型结果`);
  }
  const events = [{ type: "diagnosis", diagnosis }];
  const result = await executePM({
    question,
    places,
    role: "设计研究",
    diagnosis,
    personal,
    signal,
    onEvent: (event) => events.push(event),
  });
  const firstPlan = events.find((event) => event.type === "plan")?.plan;
  if (firstPlan?.modelGenerated !== true) {
    throw new Error(`[verify] ${file} 没有使用模型动态规划`);
  }
  if (result.report.modelGenerated !== true) {
    throw new Error(`[verify] ${file} 没有使用模型终审统稿`);
  }
  const designResults = result.report.results.filter((item) => item.task.group === "设计");
  console.log(`[verify] 设计岗位锚点选择：${designResults.map((item) => `${item.task.role}:${item.selectedAnchorIds?.length ?? 0}/${item.spatialLayout?.nodes.length ?? 0}`).join("，")}`);
  if (!designResults.some((item) => (item.selectedAnchorIds?.length ?? 0) >= 2 && (item.spatialLayout?.nodes.length ?? 0) >= 2)) {
    throw new Error(`[verify] ${file} 设计岗位没有从真实候选集中选出至少两个空间锚点`);
  }
  const reflections = events.filter((event) => event.type === "pm_reflect");
  if (!reflections.every((event) => event.reflection.modelGenerated === true)) {
    throw new Error(`[verify] ${file} PM 反思没有由模型生成`);
  }
  if (requireReflection && !events.some((event) => event.type === "return_dispatch" && event.reflection?.decision !== "complete_task")) {
    throw new Error(`[verify] ${file} 没有展示 PM 反思后的深化调度`);
  }
  const payload = {
    version: 1,
    generatedAt: new Date().toISOString(),
    question,
    places,
    diagnosis,
    events,
    report: result.report,
    rounds: result.rounds,
  };
  const output = path.join(here, "public", "research", file);
  await mkdir(path.dirname(output), { recursive: true });
  await writeFile(output, JSON.stringify(payload, null, 2), "utf8");
  const tools = [...new Set(events.filter((event) => event.type === "tool_called").map((event) => event.tool))];
  console.log(`[verify] ${file} 完成，${events.length} 个事件，${tools.length} 类工具`);
  console.log(`[verify] 主动追问：${diagnosis.clarifyQuestion}`);
  console.log(`[verify] 工具：${tools.join("、")}`);
  console.log(`[verify] 核心摘要：${result.report.executiveSummary.slice(0, 240)}`);
}

const envFile = await loadEnv();
configureSystemProxy();
if (!envFile) console.warn("[verify] 未找到 .env.local，将使用当前进程环境变量");
const selectedCase = process.env.PM_VERIFY_CASE?.toUpperCase();
if (!selectedCase || selectedCase === "A") {
  await runCase({
    file: "yuelu-hnu-fusion.json",
    question: "岳麓山如何和湖南大学更深的融合？",
    places: ["岳麓山"],
  });
}
if (!selectedCase || selectedCase === "B") {
  await runCase({
    file: "concert-siting-11hills.json",
    question: "哪一座山适合开演唱会？",
    places: ["书堂山", "麻潭山", "鹅羊山", "秀峰山", "谷山", "岳麓山", "凤凰山", "天马山", "狮峰山", "大王山", "昭山"],
    requireReflection: true,
  });
}
