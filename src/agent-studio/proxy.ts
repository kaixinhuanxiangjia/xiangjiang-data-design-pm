import { execFileSync } from "node:child_process";

/** Resolve the proxy without hard-coding a developer's local port. */
export function detectSystemProxy(): string | undefined {
  const env = process.env.HTTPS_PROXY || process.env.https_proxy ||
    process.env.HTTP_PROXY || process.env.http_proxy;
  if (env?.trim()) return normalizeProxy(env.trim());
  if (process.platform !== "win32") return undefined;
  try {
    const output = execFileSync("reg", ["query",
      "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings",
      "/v", "ProxyEnable", "/v", "ProxyServer"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    if (!/ProxyEnable\s+REG_DWORD\s+0x1/i.test(output)) return undefined;
    const match = output.match(/ProxyServer\s+REG_SZ\s+([^\r\n]+)/i);
    const value = match?.[1]?.trim();
    if (!value) return undefined;
    const candidate = value.includes("=")
      ? value.split(";").find(part => /^(?:https?|socks)/i.test(part))?.split("=")[1]
      : value;
    return candidate ? normalizeProxy(candidate.trim()) : undefined;
  } catch { return undefined; }
}

export function normalizeProxy(value: string): string {
  return /^[a-z][a-z\d+.-]*:\/\//i.test(value) ? value : "http://" + value;
}

/** Node 24 can use the standard env-proxy implementation when enabled. */
export function configureSystemProxy() {
  const proxy = detectSystemProxy();
  if (!proxy) return undefined;
  if (!process.env.HTTPS_PROXY) process.env.HTTPS_PROXY = proxy;
  if (!process.env.HTTP_PROXY) process.env.HTTP_PROXY = proxy;
  process.env.NODE_USE_ENV_PROXY = "1";
  return proxy;
}
