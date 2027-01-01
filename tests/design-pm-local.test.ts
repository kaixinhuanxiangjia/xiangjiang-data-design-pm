import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST } from "@/app/atlas-api/route";
import * as team from "@/src/agent-studio/team";
import * as store from "@/src/atlas/store";
import { examples } from "@/src/design-pm/examples";
import * as server from "@/src/design-pm/server";

const host = "127.0.0.1:39001";
const key = "unit-test-server-only";
const input = {
  action: "pm-local", question: examples[1].question,
  clarification: "", includeExamples: true,
};
const browserProfile = {
  endpoint: "https://api.openai.com/v1", model: "client-model", key: "unit-test-browser-only",
};

function call(data: object, headers: Record<string, string> = {}) {
  const address = headers.host || host;
  const origin = address.endsWith(".test") ? "https://" + address : "http://" + address;
  return POST(new Request(origin + "/atlas-api", {
    method: "POST",
    headers: { host: address, origin, "content-type": "application/json", ...headers },
    body: JSON.stringify(data),
  }));
}

beforeEach(() => {
  vi.stubEnv("XJ_PM_LOCAL_HOST", host);
  vi.stubEnv("XJ_PM_DEEPSEEK_KEY", key);
  vi.stubEnv("STUDIO_ORIGIN", "https://team.test");
  vi.stubGlobal("fetch", vi.fn(() => { throw Error("测试期间禁止联网"); }));
  vi.spyOn(team, "identity").mockReturnValue(null);
  vi.spyOn(store, "reader").mockReturnValue(undefined);
  vi.spyOn(store, "save").mockImplementation(() => { throw Error("测试期间禁止写库"); });
  vi.spyOn(server, "runPM").mockImplementation(async (_, __, send) => {
    send({ type: "done", review: examples[1].review });
  });
});
afterEach(() => {
  try {
    expect(fetch).not.toHaveBeenCalled();
    expect(store.save).not.toHaveBeenCalled();
  } finally {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});

it("本机初始化只声明可用性，模型凭据和临时身份均不返回浏览器", async () => {
  const res = await call({ action: "init" });
  expect(res.status).toBe(200);
  expect(res.headers.get("cache-control")).toContain("no-store");
  expect(res.headers.has("set-cookie")).toBe(false);
  const body = await res.json();
  expect(body.pmLocal).toBe(true);
  expect(body.account).toBeUndefined();
  expect(JSON.stringify(body)).not.toContain(key);
  expect(server.runPM).not.toHaveBeenCalled();
});

it("本机运行只使用启动器的 DeepSeek 配置，忽略客户端传入的模型、账号与资料", async () => {
  const res = await call({
    ...input, account: "other", personal: browserProfile, sources: [{ title: "客户端内容" }],
  }, { "x-forwarded-for": "::ffff:127.0.0.1", "x-forwarded-host": host, "x-real-ip": "127.0.0.1" });
  expect(res.ok).toBe(true);
  expect(res.headers.get("content-type")).toContain("application/x-ndjson");
  expect(res.headers.get("cache-control")).toContain("no-store");
  expect(res.headers.has("set-cookie")).toBe(false);
  const text = await res.text();
  expect(JSON.parse(text)).toEqual({ type: "done", review: examples[1].review });
  expect(text).not.toContain(key);
  expect(text).not.toContain(browserProfile.key);
  expect(store.reader).not.toHaveBeenCalled();
  expect(server.runPM).toHaveBeenCalledExactlyOnceWith({
    ...input, action: "design-pm",
    personal: { endpoint: "https://api.deepseek.com", model: "deepseek-chat", key,
      options: { temperature: 0.35, timeout: 180 } },
  }, expect.any(AbortSignal), expect.any(Function));
});

it.each([
  ["非启动端口", { host: "127.0.0.1:39002" }],
  ["本机别名", { host: "localhost:39001" }],
  ["托管站点", { host: "team.test" }],
  ["不同的转发主机", { "x-forwarded-host": "team.test" }],
  ["外部代理地址", { "x-forwarded-for": "192.0.2.8" }],
  ["混合转发链", { "x-forwarded-for": "192.0.2.8, 127.0.0.1" }],
  ["外部真实地址", { "x-real-ip": "192.0.2.8" }],
  ["相互矛盾的代理信息", { "x-real-ip": "192.0.2.8", "x-forwarded-for": "::1" }],
] as [string, Record<string, string>][])("%s 不开放本机能力，即使附带有效个人配置", async (_, headers) => {
  const init = await call({ action: "init" }, headers);
  expect((await init.json()).pmLocal).toBe(false);
  const res = await call({ ...input, personal: browserProfile }, headers);
  expect([400, 403]).toContain(res.status);
  expect(await res.text()).not.toContain(key);
  expect(server.runPM).not.toHaveBeenCalled();
});

it("缺少启动配置或密钥格式不合法时关闭本机能力", async () => {
  for (const [name, value] of [
    ["XJ_PM_LOCAL_HOST", undefined],
    ["XJ_PM_DEEPSEEK_KEY", undefined],
    ["XJ_PM_DEEPSEEK_KEY", "invalid key"],
  ] as const) {
    vi.stubEnv(name, value);
    expect((await (await call({ action: "init" })).json()).pmLocal).toBe(false);
    expect((await call(input)).ok).toBe(false);
    vi.stubEnv(name, name === "XJ_PM_LOCAL_HOST" ? host : key);
  }
  expect(server.runPM).not.toHaveBeenCalled();
});

it("本机请求仍须同源、使用 JSON，且不能将密钥放在研究内容中", async () => {
  for (const headers of [
    { origin: "" }, { origin: "https://team.test" }, { "sec-fetch-site": "cross-site" },
    { "content-type": "text/plain" },
  ] as Record<string, string>[]) {
    expect((await call(input, headers)).status).toBe(403);
  }
  for (const override of [{ question: key }, { clarification: "补充 " + key }, { question: "" }]) {
    const res = await call({ ...input, ...override });
    expect(res.status).toBe(400);
    expect(await res.text()).not.toContain(key);
  }
  expect(server.runPM).not.toHaveBeenCalled();
});

it("启用本机模式不授予常规研究或个人记录权限", async () => {
  const personalRun = { ...input, action: "design-pm", account: "pm-loopback", personal: browserProfile };
  expect((await call(personalRun)).status).toBe(401);
  expect((await call({ action: "mine", account: "pm-loopback" })).status).toBe(401);
  vi.mocked(store.reader).mockReturnValue({ id: "reader", name: "读者" });
  expect((await call(personalRun)).status).toBe(401);
  const authorized = await call({ ...personalRun, account: "reader" });
  expect(authorized.ok).toBe(true);
  await authorized.text();
  expect(server.runPM).toHaveBeenCalledTimes(1);
  expect(vi.mocked(server.runPM).mock.calls[0][0].personal).toEqual(browserProfile);
});

it("同一本机身份不能重复启动，完成后可再次运行", async () => {
  const gate = Promise.withResolvers<void>();
  vi.mocked(server.runPM).mockImplementationOnce(() => gate.promise);
  const first = await call(input);
  try {
    expect(first.ok).toBe(true);
    expect((await call({ ...input, account: "another" })).status).toBe(429);
    expect(server.runPM).toHaveBeenCalledTimes(1);
  } finally {
    gate.resolve();
    await first.text();
  }
  const next = await call(input);
  expect(next.ok).toBe(true);
  await next.text();
  expect(server.runPM).toHaveBeenCalledTimes(2);
});
