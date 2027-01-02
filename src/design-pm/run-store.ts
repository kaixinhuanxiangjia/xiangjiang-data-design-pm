import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export type PMRunEnvelope = {
  id: string;
  createdAt: string;
  question: string;
  places: string[];
  events: unknown[];
  diagnosis?: unknown;
  report?: unknown;
};

const root = () => process.env.PM_RUNS_DIR || join(process.cwd(), ".data", "pm-runs");
const safeId = (id: string) => /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,100}$/.test(id);

export function savePMRun(run: PMRunEnvelope) {
  if (!safeId(run.id)) throw new Error("无效的研究轨迹 ID");
  const dir = root();
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const target = join(dir, `${run.id}.json`);
  const temp = `${target}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(run, null, 2), { encoding: "utf8", mode: 0o600 });
  renameSync(temp, target);
  return run.id;
}

export function listPMRuns(limit = 50) {
  const dir = root();
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true, encoding: "utf8" })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
    .map((entry) => {
      const id = entry.name.slice(0, -5);
      try {
        const run = JSON.parse(readFileSync(join(dir, entry.name), "utf8")) as PMRunEnvelope;
        return { id, createdAt: run.createdAt, question: run.question, places: Array.isArray(run.places) ? run.places : [], eventCount: Array.isArray(run.events) ? run.events.length : 0, complete: !!run.report };
      } catch {
        return undefined;
      }
    })
    .filter((entry): entry is NonNullable<typeof entry> => !!entry)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, Math.max(1, Math.min(limit, 200)));
}

export function readPMRun(id: string): PMRunEnvelope | undefined {
  if (!safeId(id)) return undefined;
  try {
    const value = JSON.parse(readFileSync(join(root(), `${id}.json`), "utf8")) as PMRunEnvelope;
    return { ...value, places: Array.isArray(value.places) ? value.places : [], events: Array.isArray(value.events) ? value.events : [] };
  } catch {
    return undefined;
  }
}
