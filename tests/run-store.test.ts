import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listPMRuns, readPMRun, savePMRun } from "../src/design-pm/run-store";

const dirs: string[] = [];
afterEach(() => {
  const dir = dirs.pop();
  if (dir) rmSync(dir, { recursive: true, force: true });
  delete process.env.PM_RUNS_DIR;
});

describe("PM history store", () => {
  it("lists and reads complete and partial runs without crashing", () => {
    const dir = mkdtempSync(join(tmpdir(), "xiangjiang-pm-"));
    dirs.push(dir);
    process.env.PM_RUNS_DIR = dir;
    savePMRun({ id: "run-complete", createdAt: "2027-01-02T02:00:00Z", question: "哪座山适合演唱会？", places: ["大王山"], events: [{ type: "plan" }], report: { title: "完成" } });
    savePMRun({ id: "run-partial", createdAt: "2027-01-02T03:00:00Z", question: "岳麓山如何融合？", places: ["岳麓山"], events: [{ type: "diagnosis" }] });
    const list = listPMRuns();
    expect(list.map((item) => item.id)).toEqual(["run-partial", "run-complete"]);
    expect(list[0].complete).toBe(false);
    expect(list[1].complete).toBe(true);
    expect(readPMRun("run-partial")?.events).toHaveLength(1);
  });
});
