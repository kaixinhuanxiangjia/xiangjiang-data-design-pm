// Usage: node scripts/pm-local.mjs --env=path/to/.env.local [--dev] [--port=3035] [--team]
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { spawn } from "node:child_process";
const args = process.argv.slice(2);
const opt = name => args.find(a => a.startsWith("--" + name + "="))?.slice(name.length + 3);
const port = Number(opt("port") || 3035);
if (!(Number.isInteger(port) && port > 1023 && port < 65536)) throw Error("端口无效");
const file = opt("env");
const key = file ? parseEnv(readFileSync(file, "utf8")).LLM_API_KEY : process.env.LLM_API_KEY;
if (!key) throw Error("本地运行需要通过 --env 指定含 LLM_API_KEY 的配置文件。");
const child = spawn(process.execPath, [
  "node_modules/next/dist/bin/next", ...(args.includes("--dev") ? ["dev","--webpack"] : ["start"]),
  "-H", "127.0.0.1", "-p", String(port)
], {
  env: { ...process.env, NEXT_TELEMETRY_DISABLED:"1", XJ_PM_LOCAL_HOST:"127.0.0.1:" + port,
    XJ_PM_DEEPSEEK_KEY:key, PM_TEAM_PUBLIC:args.includes("--team") ? "1" : "0" },
  stdio:"inherit", windowsHide:true,
});
child.on("exit", code => { process.exitCode = code ?? 1; });
for (const sig of ["SIGINT","SIGTERM"]) process.once(sig, () => child.kill(sig));
