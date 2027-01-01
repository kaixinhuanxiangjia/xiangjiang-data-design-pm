import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const file = () => join(process.cwd(), ".data", "design-pm-history.json");
const validOrigin = (request: Request) => {
  const origin = request.headers.get("origin");
  return !origin || origin === new URL(request.url).origin;
};

export async function GET(request: Request) {
  if (!validOrigin(request)) return Response.json({ error: "来源不受信任" }, { status: 403 });
  try {
    const raw = await readFile(file(), "utf8");
    const data = JSON.parse(raw);
    return Response.json(Array.isArray(data) ? data.slice(0, 10) : []);
  } catch {
    return Response.json([]);
  }
}

export async function POST(request: Request) {
  if (!validOrigin(request)) return Response.json({ error: "来源不受信任" }, { status: 403 });
  const raw = await request.text();
  if (raw.length > 2_000_000) return Response.json({ error: "研究记录过大" }, { status: 413 });
  let data: unknown;
  try { data = JSON.parse(raw); } catch { return Response.json({ error: "记录格式无效" }, { status: 400 }); }
  if (!Array.isArray(data)) return Response.json({ error: "记录格式无效" }, { status: 400 });
  const target = file();
  const temporary = target + ".tmp";
  await mkdir(join(process.cwd(), ".data"), { recursive: true });
  await writeFile(temporary, JSON.stringify(data.slice(0, 10)), "utf8");
  await rename(temporary, target);
  return Response.json({ ok: true, count: Math.min(data.length, 10) });
}
