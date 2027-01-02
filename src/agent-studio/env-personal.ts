import { personalSchema, type Personal } from "./personal";

/** Resolve the local development model without ever returning credentials to the browser. */
export function envPersonal(): Personal | undefined {
  const key = process.env.LLM_API_KEY?.trim();
  if (!key) return undefined;
  const parsed = personalSchema.safeParse({
    endpoint: process.env.LLM_BASE_URL?.trim() || "https://api.deepseek.com",
    model: (() => { const configured = process.env.LLM_MODEL?.trim(); return configured && configured !== "deepseek-flash" ? configured : "deepseek-chat"; })(),
    key,
    options: { maxTokens: 3000, timeout: 120, thinking: "disabled" },
  });
  return parsed.success ? parsed.data : undefined;
}
