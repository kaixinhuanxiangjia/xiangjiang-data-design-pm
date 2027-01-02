import { afterEach, describe, expect, it } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { matchEntry, queryKnowledgeHub, readTeamKnowledge } from "@/src/design-pm/knowledge-hub";
import { searchClassics, XIANGJIANG_HILLS } from "@/src/design-pm/classics";

const dirs: string[] = [];
afterEach(async () => {
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
  delete process.env.TEAM_KNOWLEDGE_PATH;
});

describe("knowledge hub", () => {
  it("reads synced team knowledge without exposing credentials", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "xiangjiang-knowledge-"));
    dirs.push(dir);
    const file = path.join(dir, "team-knowledge.json");
    await writeFile(file, JSON.stringify({ entries: [{ title: "岳麓山入口", body: "公开线索·待核：入口需要现场核实。", url: "https://example.com/a", hill: "岳麓山", dimension: "连接" }] }));
    process.env.TEAM_KNOWLEDGE_PATH = file;
    const rows = readTeamKnowledge();
    expect(rows).toHaveLength(1);
    const result = await queryKnowledgeHub({ mountains: ["岳麓山"], question: "入口", limit: 20 });
    expect(result.evidence.some((item) => item.source === "team-knowledge")).toBe(true);
    expect(JSON.stringify(result)).not.toContain("API_KEY");
    expect(JSON.stringify(result)).not.toContain("登录码");
  });

  it("keeps local historical evidence available offline", async () => {
    const result = await queryKnowledgeHub({ mountains: ["昭山"], question: "潇湘八景 古渡" });
    expect(result.evidence.some((item) => item.source === "classics" && item.hill === "昭山")).toBe(true);
    expect(result.counts.web).toBe(0);
  });

  it("surfaces cited classical originals without turning them into present-day facts", () => {
    const excerpts = searchClassics("书院 文脉 古诗", ["岳麓山"], 20).map((item) => item.excerpt).join("\n");
    expect(excerpts).toContain("玉泉之南麓山殊");
    expect(excerpts).toContain("成就人才");
    expect(excerpts).toContain("不能替代");
  });

  it("keeps every formal hill connected to a historical lead and a spatial profile", async () => {
    for (const hill of XIANGJIANG_HILLS) {
      expect(searchClassics("", [hill], 1), hill).toHaveLength(1);
    }
    const result = await queryKnowledgeHub({ mountains: ["岳麓山"], limit: 20 });
    expect(result.counts.spatial).toBeGreaterThan(0);
    expect(result.evidence.some((item) => item.source === "spatial" && item.excerpt.includes("中心坐标"))).toBe(true);
  });

  it("maps landmark aliases and English dimension IDs into ranked team evidence", () => {
    const entry = { title: "岳麓书院开放机制", body: "会讲与湖南大学日常教学的连接", dimension: "connectivity" };
    expect(matchEntry(entry, ["岳麓山"], ["连接"], "书院")).toBeGreaterThan(0);
    expect(matchEntry(entry, ["大王山"], ["连接"], "书院")).toBe(0);
    expect(matchEntry({ ...entry, title: "一般资料", body: "湖南大学" }, ["岳麓山"], ["connectivity"], "")).toBeGreaterThan(0);
  });
});
