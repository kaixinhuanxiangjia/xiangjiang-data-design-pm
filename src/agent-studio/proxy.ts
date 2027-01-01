import { execFileSync } from "node:child_process";

/** Resolve the proxy without hard-coding a developer's local port. */
export function detectSystemProxy(): string | undefined {
  const fromRegistry = process.platform === "win32" ? (() => {
    try {
      const output = execFileSync(
        "reg",
        ["query", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings"],
        { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
      );
      if (!/ProxyEnable\s+REG_DWORD\s+0x1/i.test(output)) return undefined;
      const match = output.match(/ProxyServer\s+REG_SZ\s+([^\r\n]+)/i);
      const value = match?.[1]?.trim();
      if (!value) return undefined;
      const candidate = value.includes("=")
        ? value.split(";").find((part) => /^(?:https?|socks)/i.test(part))?.split("=")[1]
        : value;
      return candidate ? normalizeProxy(candidate.trim()) : undefined;
    } catch { return undefined; }
  })() : undefined;
  // Windows' registry setting is the source of truth when enabled. This avoids
  // inheriting a stale HTTP_PROXY value from a previous Clash port.
  if (fromRegistry) return fromRegistry;
  const env = process.env.HTTPS_PROXY || process.env.https_proxy ||
    process.env.HTTP_PROXY || process.env.http_proxy;
  if (env?.trim()) return normalizeProxy(env.trim());
  return undefined;
}

export function normalizeProxy(value: string): string {
  return /^[a-z][a-z\d+.-]*:\/\//i.test(value) ? value : "http://" + value;
}

/** Node 24 can use the standard env-proxy implementation when enabled. */
export function configureSystemProxy() {
  const proxy = detectSystemProxy();
  if (!proxy) return undefined;
  // Keep both Node's fetch and libraries that read only one of these names on
  // the same active port. The process-local override prevents a stale shell
  // variable from winning over the registry setting.
  process.env.HTTPS_PROXY = proxy;
  process.env.HTTP_PROXY = proxy;
  process.env.NODE_USE_ENV_PROXY = "1";
  return proxy;
}
