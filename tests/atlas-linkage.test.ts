import { describe, expect, it } from "vitest";
import { normalizeSpatialLayout, spatialRouteIndices } from "../user-atlas/design-layer";
import { resolveAtlasMountainKey } from "../user-atlas/map";
import { parsePMNdjson } from "../user-atlas/pm-client";

describe("native PM spatial linkage", () => {
  it("drops malformed nodes without shifting the model route", () => {
    const layout = normalizeSpatialLayout({
      mountain: "岳麓山",
      nodes: [
        { code: "01", name: "入口", tileAt: [1, 2] },
        { code: "02", name: "坏点", tileAt: [Number.NaN, 0] },
        { code: "03", name: "林下空间", tileAt: [3, 4] },
      ],
      path: [0, 1, 2, 99],
    });
    expect(layout.nodes.map((node) => node.name)).toEqual(["入口", "林下空间"]);
    expect(spatialRouteIndices(layout)).toEqual([0, 1]);
  });

  it("resolves report mountain names to native atlas keys", () => {
    expect(resolveAtlasMountainKey("岳麓山", { yuelu: { name: "岳麓山" } })).toBe("yuelu");
    expect(resolveAtlasMountainKey("yuelu", { yuelu: { name: "岳麓山" } })).toBe("yuelu");
  });
});


describe("native PM stream protocol", () => {
  it("parses complete events and keeps a partial tail", () => {
    const first = parsePMNdjson('{"type":"plan","plan":{"tasks":[]}}\n{"type":"task_start","task":{"id":"x","role":"r","group":"研究","job":"","output":"","dependsOn":[],"tools":[],"searchQueries":[]}}');
    expect(first.events).toHaveLength(1);
    expect(first.events[0].type).toBe("plan");
    expect(first.remainder).toContain('{"type":"task_start"');
    const second = parsePMNdjson('\n', first.remainder);
    expect(second.events[0].type).toBe("task_start");
    expect(second.remainder).toBe("");
  });
});
