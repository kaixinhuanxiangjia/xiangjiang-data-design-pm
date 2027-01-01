import { describe, expect, it } from "vitest";
import { mountains, ranges } from "../src/agent-studio/mountains";
import {
  queryMountainSpatialProfile,
  suggestAnchorPoints,
  supportedMountains,
} from "../src/design-pm/spatial-tool";

describe("真实空间查询工具", () => {
  it("为 11 座正式山体返回真实中心、地形和站点", () => {
    const names = mountains.map((key) => ranges[key].name);
    const profiles = queryMountainSpatialProfile(names);
    expect(profiles).toHaveLength(11);
    expect(supportedMountains).toEqual(names);
    for (const profile of profiles) {
      expect(profile.center[0]).toBeGreaterThan(112.7);
      expect(profile.center[0]).toBeLessThan(113.2);
      expect(profile.center[1]).toBeGreaterThan(27.8);
      expect(profile.center[1]).toBeLessThan(28.6);
      expect(profile.terrain.sampleCount).toBeGreaterThan(1000);
      expect(profile.terrain.elevationMaxMeters).toBeGreaterThan(profile.terrain.elevationMinMeters);
      expect(profile.tile.widthMeters).toBeGreaterThan(0);
      expect(profile.transitStops.length).toBeGreaterThan(0);
      expect(profile.transitStops[0].distanceMeters).toBeGreaterThanOrEqual(0);
      expect(profile.anchors.length).toBeGreaterThan(0);
      expect(profile.sources.every((source) => source.length > 0)).toBe(true);
    }
  });

  it("不会把未知山名伪装成有坐标的空间结果", () => {
    expect(queryMountainSpatialProfile(["不存在的山"])).toEqual([]);
    expect(suggestAnchorPoints("不存在的山")).toEqual([]);
  });

  it("支持意图词对真实候选点排序", () => {
    const points = suggestAnchorPoints("岳麓山", "亭");
    expect(points.length).toBeGreaterThan(0);
    expect(points.every((point) => point.precision === "公开底图")).toBe(true);
  });
});
