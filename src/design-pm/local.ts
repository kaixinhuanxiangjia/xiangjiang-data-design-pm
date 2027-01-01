import { personalSchema } from "../agent-studio/personal";

// Enabled only by the local launcher. Hosted clients still use Atlas personal accounts.
export function localModel(headers: Headers, modelOverride?: unknown, temperatureOverride?: unknown) {
  const host = headers.get("host");
  const forwarded = ["x-forwarded-for", "x-real-ip"].map(name => headers.get(name));
  if (!host || !/^127\.0\.0\.1:\d+$/.test(host) ||
      forwarded.some(ip => ip !== null && !["127.0.0.1", "::ffff:127.0.0.1", "::1"].includes(ip)) ||
      headers.get("x-forwarded-host") && headers.get("x-forwarded-host") !== host ||
      process.env.XJ_PM_LOCAL_HOST !== host || !process.env.XJ_PM_DEEPSEEK_KEY) return;
  const model = typeof modelOverride === "string" && modelOverride.trim()
    ? modelOverride.trim() : process.env.XJ_PM_DEEPSEEK_MODEL?.trim() || "deepseek-chat";
  const configuredTemperature = Number(process.env.XJ_PM_TEMPERATURE ?? 0.35);
  const temperature = typeof temperatureOverride === "number" && Number.isFinite(temperatureOverride)
    ? temperatureOverride : configuredTemperature;
  const result = personalSchema.safeParse({
    endpoint:"https://api.deepseek.com",
    model,
    key:process.env.XJ_PM_DEEPSEEK_KEY,
    options: { temperature, timeout: 180 },
  });
  return result.success ? result.data : undefined;
}
