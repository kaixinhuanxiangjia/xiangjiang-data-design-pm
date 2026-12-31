import { personalSchema } from "../agent-studio/personal";

// Enabled only by the local launcher. Hosted clients still use Atlas personal accounts.
export function localModel(headers: Headers) {
  const host = headers.get("host");
  const forwarded = ["x-forwarded-for", "x-real-ip"].map(name => headers.get(name));
  if (!host || !/^127\.0\.0\.1:\d+$/.test(host) ||
      forwarded.some(ip => ip !== null && !["127.0.0.1", "::ffff:127.0.0.1", "::1"].includes(ip)) ||
      headers.get("x-forwarded-host") && headers.get("x-forwarded-host") !== host ||
      process.env.XJ_PM_LOCAL_HOST !== host || !process.env.XJ_PM_DEEPSEEK_KEY) return;
  const result = personalSchema.safeParse({
    endpoint:"https://api.deepseek.com", model:"deepseek-flash", key:process.env.XJ_PM_DEEPSEEK_KEY,
  });
  return result.success ? result.data : undefined;
}
