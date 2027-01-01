import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import tiles from "../../user-atlas/geo.json";
import transit from "../../user-atlas/transit.json";
import { ranges, mountains, type Mountain } from "../agent-studio/mountains";
import { unproject } from "../experience/geo";

type Tile = (typeof tiles)[keyof typeof tiles];
type StopTuple = [number, string, string, number, number];
type Coordinate = [number, number];
type GeoFeature = {
  id?: string;
  properties?: Record<string, string | undefined>;
  geometry?: { type: string; coordinates: unknown };
};

type GeoFeatureCollection = { type: "FeatureCollection"; features: GeoFeature[] };

export type SpatialStop = {
  id: number;
  name: string;
  kind: string;
  coordinates: Coordinate;
  distanceMeters: number;
  walkMinutesReference: number;
  source: string;
};

export type AnchorPoint = {
  id: string;
  name: string;
  kind: "入口" | "地标" | "交通节点" | "地图要素";
  coordinates: Coordinate;
  distanceMeters: number;
  source: string;
  precision: "公开底图";
};

export type TerrainProfile = {
  elevationMinMeters: number;
  elevationMaxMeters: number;
  elevationMeanMeters: number;
  reliefMeters: number;
  sampleCount: number;
  source: string;
};

export type MountainSpatialProfile = {
  mountain: string;
  key: Mountain;
  center: Coordinate;
  tile: {
    widthMeters: number;
    depthMeters: number;
    gridWidth: number;
    gridHeight: number;
  };
  terrain: TerrainProfile;
  transitStops: SpatialStop[];
  anchors: AnchorPoint[];
  sources: string[];
};

const ORIGIN: Coordinate = [112.965, 28.195];
const COS_LAT = Math.cos((ORIGIN[1] * Math.PI) / 180);
const GEO_SOURCE = "OpenStreetMap snapshot · user-atlas/data/xiangjiang.geojson";
const TRANSIT_SOURCE = "OpenStreetMap via Overpass API · user-atlas/transit.json";
const DEM_SOURCE = "Copernicus GLO-30 / Mapzen Terrain Tiles · user-atlas/geo.json";

const byName = new Map<string, Mountain>(mountains.map((key) => [ranges[key].name, key]));
const aliases = new Map<string, Mountain>([
  ["岳麓", "yuelu"],
  ["麓山", "yuelu"],
  ["嶽麓山", "yuelu"],
]);

let featureCache: GeoFeature[] | undefined;
function loadFeatures() {
  if (featureCache) return featureCache;
  const path = resolve(process.cwd(), "user-atlas/data/xiangjiang.geojson");
  try {
    featureCache = (JSON.parse(readFileSync(path, "utf8")) as GeoFeatureCollection).features;
  } catch {
    featureCache = [];
  }
  return featureCache;
}

function resolveMountain(name: string): Mountain | undefined {
  const normalized = name.normalize("NFKC").trim();
  if (byName.has(normalized)) return byName.get(normalized);
  if (aliases.has(normalized)) return aliases.get(normalized);
  return mountains.find((key) => normalized.includes(ranges[key].name));
}

function centerFor(tile: Tile): Coordinate {
  if (!("point" in tile)) throw new Error("指定山体缺少底图中心点");
  return unproject([tile.point[0] * 10, tile.point[1] * 10]);
}

function distanceMeters(a: Coordinate, b: Coordinate) {
  const dx = (b[0] - a[0]) * 111320 * COS_LAT;
  const dy = (b[1] - a[1]) * 111320;
  return Math.hypot(dx, dy);
}

function geometryPoint(geometry: GeoFeature["geometry"]): Coordinate | undefined {
  if (!geometry) return undefined;
  const points: Coordinate[] = [];
  const collect = (value: unknown) => {
    if (!Array.isArray(value)) return;
    if (value.length >= 2 && typeof value[0] === "number" && typeof value[1] === "number") {
      points.push([value[0], value[1]]);
      return;
    }
    value.forEach(collect);
  };
  collect(geometry.coordinates);
  if (!points.length) return undefined;
  const [lng, lat] = points.reduce(
    (sum, point) => [sum[0] + point[0], sum[1] + point[1]] as Coordinate,
    [0, 0] as Coordinate,
  );
  return [lng / points.length, lat / points.length];
}

function anchorKind(name: string, properties: Record<string, string | undefined>): AnchorPoint["kind"] {
  if (/(入口|东门|南门|西门|北门|门岗)/.test(name)) return "入口";
  if (/(公园|亭|书院|渡|码头|窑|陵|墓|洲|湖|塔|桥|寺|故居|纪念|广场|剧院|博物馆|大学|车站|地铁)/.test(name)) return "地标";
  if (properties.highway || properties.railway || properties.public_transport) return "交通节点";
  return "地图要素";
}

function terrain(tile: Tile): TerrainProfile {
  if (!("dem" in tile) || typeof tile.dem !== "string") throw new Error("指定山体缺少 DEM");
  const bytes = Buffer.from(tile.dem, "base64");
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  const sampleCount = Math.floor(bytes.length / 2);
  for (let offset = 0; offset < bytes.length - 1; offset += 2) {
    const value = bytes.readInt16LE(offset) / 10;
    min = Math.min(min, value);
    max = Math.max(max, value);
    sum += value;
  }
  return {
    elevationMinMeters: Number(min.toFixed(1)),
    elevationMaxMeters: Number(max.toFixed(1)),
    elevationMeanMeters: Number((sum / sampleCount).toFixed(1)),
    reliefMeters: Number((max - min).toFixed(1)),
    sampleCount,
    source: DEM_SOURCE,
  };
}

function nearbyStops(center: Coordinate, limit = 8): SpatialStop[] {
  return (transit.stops as StopTuple[])
    .map(([id, name, kind, lon, lat]) => {
      const coordinates: Coordinate = [lon, lat];
      const distance = distanceMeters(center, coordinates);
      return {
        id,
        name,
        kind,
        coordinates,
        distanceMeters: Math.round(distance),
        walkMinutesReference: Math.max(1, Math.ceil(distance / 80)),
        source: TRANSIT_SOURCE,
      } satisfies SpatialStop;
    })
    .sort((a, b) => a.distanceMeters - b.distanceMeters)
    .slice(0, limit);
}

function nearbyAnchors(center: Coordinate, tile: Tile, limit = 8): AnchorPoint[] {
  if (!("X" in tile) || !("Z" in tile)) return [];
  const radius = Math.max(tile.X, tile.Z) * 500 + 1500;
  const candidates = loadFeatures()
    .map((feature) => {
      const name = feature.properties?.name;
      const coordinates = geometryPoint(feature.geometry);
      if (!name || !coordinates) return undefined;
      const distance = distanceMeters(center, coordinates);
      return {
        id: `osm-${(feature.id || name).replaceAll("/", "-")}`,
        name,
        kind: anchorKind(name, feature.properties || {}),
        coordinates,
        distanceMeters: Math.round(distance),
        source: `https://www.openstreetmap.org/${feature.id || ""}`.replace(/\/$/, ""),
        precision: "公开底图" as const,
        distance,
      };
    })
    .filter((candidate): candidate is AnchorPoint & { distance: number } => !!candidate && candidate.distance <= radius)
    .sort((a, b) => {
      const aPriority = /(入口|公园|亭|书院|渡|码头|窑|陵|墓|洲|湖|塔|桥|寺|故居|纪念)/.test(a.name) ? 0 : 1;
      const bPriority = /(入口|公园|亭|书院|渡|码头|窑|陵|墓|洲|湖|塔|桥|寺|故居|纪念)/.test(b.name) ? 0 : 1;
      return aPriority - bPriority || a.distance - b.distance;
    });
  const unique: AnchorPoint[] = [];
  const names = new Set<string>();
  for (const candidate of candidates) {
    if (names.has(candidate.name)) continue;
    names.add(candidate.name);
    const { id, name, kind, coordinates, distanceMeters, source, precision } = candidate;
    unique.push({ id, name, kind, coordinates, distanceMeters, source, precision });
    if (unique.length >= limit) break;
  }
  return unique;
}

export function queryMountainSpatialProfile(mountainNames: string[]): MountainSpatialProfile[] {
  return mountainNames.flatMap((name) => {
    const key = resolveMountain(name);
    if (!key) return [];
    const tile = tiles[key];
    const center = centerFor(tile);
    const anchors = nearbyAnchors(center, tile);
    const stops = nearbyStops(center);
    const fallbackAnchors = anchors.length
      ? anchors
      : stops.slice(0, 3).map((stop) => ({
          id: `transit-${stop.id}`,
          name: stop.name,
          kind: "交通节点" as const,
          coordinates: stop.coordinates,
          distanceMeters: stop.distanceMeters,
          source: stop.source,
          precision: "公开底图" as const,
        }));
    return [
      {
        mountain: ranges[key].name,
        key,
        center,
        tile: {
          widthMeters: tile.X * 1000,
          depthMeters: tile.Z * 1000,
          gridWidth: tile.w,
          gridHeight: tile.h,
        },
        terrain: terrain(tile),
        transitStops: stops,
        anchors: fallbackAnchors,
        sources: [DEM_SOURCE, TRANSIT_SOURCE, GEO_SOURCE],
      },
    ];
  });
}

export function suggestAnchorPoints(mountain: string, intent = "") {
  const profile = queryMountainSpatialProfile([mountain])[0];
  if (!profile) return [];
  const terms = intent
    .normalize("NFKC")
    .split(/[，,、\s]+/)
    .filter(Boolean);
  return [...profile.anchors].sort((a, b) => {
    const score = (point: AnchorPoint) => terms.reduce((total, term) => total + (point.name.includes(term) ? 1 : 0), 0);
    return score(b) - score(a) || a.distanceMeters - b.distanceMeters;
  });
}

export const supportedMountains = mountains.map((key) => ranges[key].name);
export { resolveMountain };
