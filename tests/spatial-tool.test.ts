import { describe, expect, it } from "vitest";
import { mountains, ranges } from "../src/agent-studio/mountains";
import {
  queryMountainSpatialProfile,
  suggestAnchorPoints,
  supportedMountains,
  coordinateToTileAt,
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
      expect(profile.terrain.flatRatioUnder8Deg).toBeGreaterThanOrEqual(0);
      expect(profile.terrain.flatRatioUnder8Deg).toBeLessThanOrEqual(1);
      expect(profile.terrain.gentleRatio8To15Deg).toBeGreaterThanOrEqual(0);
      expect(profile.terrain.steepRatioOver25Deg).toBeGreaterThanOrEqual(0);
      expect(profile.slope.steepRatioOver25Deg).toBe(profile.terrain.steepRatioOver25Deg);
      expect(profile.tile.widthMeters).toBeGreaterThan(0);
      expect(profile.transitStops.length).toBeGreaterThan(0);
      expect(profile.transitStops[0].distanceMeters).toBeGreaterThanOrEqual(0);
      expect(profile.anchors.length).toBeGreaterThan(0);
      expect(profile.anchors.every((point) => point.tileAt.every(Number.isFinite))).toBe(true);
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

  it("把真实经纬度投影到对应山体瓦片局部坐标", () => {
    const profile = queryMountainSpatialProfile(["岳麓山"])[0];
    const at = coordinateToTileAt("岳麓山", profile.center);
    expect(Math.abs(at?.[0] ?? Infinity)).toBeLessThanOrEqual(profile.tile.widthMeters / 2000);
    expect(Math.abs(at?.[1] ?? Infinity)).toBeLessThanOrEqual(profile.tile.depthMeters / 2000);
    expect(coordinateToTileAt("黑麋峰", profile.center)).toBeUndefined();
  });
});
