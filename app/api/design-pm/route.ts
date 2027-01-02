import { randomUUID } from "node:crypto";
import { z } from "zod";
import { allowed } from "@/src/agent-studio/team";
import { personalSchema } from "@/src/agent-studio/personal";
import { envPersonal } from "@/src/agent-studio/env-personal";
import { listPMRuns, readPMRun, savePMRun } from "@/src/design-pm/run-store";

export const runtime = "nodejs";

const role = z.enum(["公众探索", "设计研究", "城市运营", "产业研究", "学术研究"]).default("设计研究");
const places = z.array(z.string().trim().min(1).max(30)).max(11).default([]);
const question = z.string().trim().min(1).max(800);
const command = z.discriminatedUnion("action", [
  z.object({ action: z.literal("pm-diagnose"), question, places, role, personal: personalSchema.optional() }),
  z.object({
    action: z.literal("pm-execute"), question, places, role,
    diagnosis: z.unknown().optional(), directionId: z.string().trim().max(80).optional(), personal: personalSchema.optional(),
  }),
  z.object({ action: z.literal("pm-runs"), limit: z.number().int().min(1).max(200).default(50) }),
  z.object({ action: z.literal("pm-run"), id: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,100}$/) }),
]);

const json = (data: unknown, status = 200) => Response.json(data, {
  status,
  headers: { "Cache-Control": "private, no-store" },
});
const fail = (message: string, status = 400) => json({ error: message }, status);
const rates = new Map<string, { minute: number; count: number }>();
function limited(key: string) {
  const minute = Math.floor(Date.now() / 60000);
  const current = rates.get(key);
  if (!current || current.minute !== minute) {
    rates.set(key, { minute, count: 1 });
    return false;
  }
  current.count += 1;
  return current.count > 12;
}

type ModuleFn = (input: Record<string, unknown>) => Promise<unknown>;
async function diagnose(input: Record<string, unknown>) {
  const engineModule = await import("@/src/design-pm/diagnose");
  const fn = ((engineModule as Record<string, unknown>).diagnosePM || (engineModule as Record<string, unknown>).diagnose) as ModuleFn | undefined;
  if (!fn) throw new Error("诊断模块未就绪");
  return fn(input);
}
async function execute(input: Record<string, unknown>) {
  const engineModule = await import("@/src/design-pm/orchestrator");
  const fn = ((engineModule as Record<string, unknown>).executePM || (engineModule as Record<string, unknown>).orchestrate) as ModuleFn | undefined;
  if (!fn) throw new Error("编排模块未就绪");
  return fn(input);
}

export async function POST(req: Request) {
  if (!allowed(req) || !req.headers.get("origin") || !req.headers.get("content-type")?.startsWith("application/json")) {
    return fail("请从本站操作", 403);
  }
  const ip = req.headers.get("x-real-ip") || req.headers.get("x-forwarded-for")?.split(",").at(-1) || "local";
  if (limited(ip)) return fail("研究请求过于频繁，请稍后再试", 429);
  const parsed = command.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("请检查问题、山体范围和模型配置");
  const input = parsed.data;
  if (input.action === "pm-runs") return json({ runs: listPMRuns(input.limit) });
  if (input.action === "pm-run") {
    const run = readPMRun(input.id);
    return run ? json(run) : fail("找不到研究轨迹", 404);
  }
  if (input.action === "pm-diagnose") {
    try {
      const result = await diagnose({ question: input.question, places: input.places, role: input.role, personal: input.personal ?? envPersonal(), signal: req.signal });
      return json({ type: "diagnosis", diagnosis: result });
    } catch (error) {
      return fail(error instanceof Error ? error.message : "诊断失败", 502);
    }
  }

  const runId = randomUUID();
  const events: unknown[] = [];
  const controller = new AbortController();
  const signal = AbortSignal.any([req.signal, controller.signal]);
  const body = new ReadableStream({
    async start(stream) {
      const encoder = new TextEncoder();
      const send = (event: unknown) => {
        events.push(event);
        if (!signal.aborted) stream.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
      };
      let diagnosisResult: unknown = input.diagnosis;
      try {
        send({ type: "run_start", runId });
        if (!diagnosisResult) {
          diagnosisResult = await diagnose({ question: input.question, places: input.places, role: input.role, personal: input.personal ?? envPersonal(), signal });
        }
        // Keep the stream contract stable when the caller supplies a diagnosis
        // from the first request or asks execute to create one here.
        send({ type: "diagnosis", diagnosis: diagnosisResult });
        send({ type: "stage", message: "设计 PM 正在匹配设计方法并组建 AI 岗位…" });
        const result = await execute({
          question: input.question,
          places: input.places,
          role: input.role,
          diagnosis: diagnosisResult,
          directionId: input.directionId,
          personal: input.personal ?? envPersonal(),
          signal,
          onEvent: send,
        });
        const record = result && typeof result === "object" ? result as Record<string, unknown> : { report: result };
        const report = record.report ?? record.finalReport ?? result;
        if (!events.some((event) => event && typeof event === "object" && (event as { type?: unknown }).type === "complete")) {
          send({ type: "complete", runId, report });
        }
        savePMRun({ id: runId, createdAt: new Date().toISOString(), question: input.question, places: input.places, diagnosis: diagnosisResult, report, events });
      } catch (error) {
        const message = error instanceof Error ? error.message : "研究执行失败";
        send({ type: "error", runId, message });
        try { savePMRun({ id: runId, createdAt: new Date().toISOString(), question: input.question, places: input.places, diagnosis: diagnosisResult, events }); } catch { /* keep the stream usable */ }
      } finally {
        if (!signal.aborted) stream.close();
      }
    },
    cancel() { controller.abort(); },
  });
  return new Response(body, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "private, no-store, no-transform", "X-Accel-Buffering": "no" } });
}
