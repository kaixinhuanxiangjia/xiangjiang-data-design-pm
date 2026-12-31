// Use a local team build first. Only the pinned, standalone public build may
// be obtained as a fallback. No accounts, cookies or keys are sent.
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
const path = "public/atlas/index.html";
if (existsSync(path)) {
  console.log("已保留现有地图文件。");
} else {
  const response = await fetch("https://studio-production-801f6975.up.railway.app/atlas", {
    redirect: "error", signal: AbortSignal.timeout(60000),
  });
  if (!response.ok) throw Error("无法取得团队地图，请使用团队地图仓构建。");
  const bytes = Buffer.from(await response.arrayBuffer());
  const hash = createHash("sha256").update(bytes).digest("hex");
  if (hash !== "c826652cb92ad48a0a2c816c352a0c448b9e9c27ab492a7a538e2f0089c46d77")
    throw Error("线上地图文件已变化。请用团队仓库构建匹配版本。");
  await mkdir("public/atlas",{ recursive:true });
  await writeFile(path, bytes, { flag:"wx" });
  console.log("本地地图已就绪。");
}
