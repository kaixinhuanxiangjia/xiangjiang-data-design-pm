#!/usr/bin/env node
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const BASE = (process.env.STUDIO_BASE_URL || "https://studio-production-801f6975.up.railway.app").replace(/\/$/, "");
const OUT = process.env.TEAM_KNOWLEDGE_PATH || path.join(process.cwd(), ".data", "team-knowledge.json");
const HILLS = ["书堂山", "麻潭山", "鹅羊山", "秀峰山", "谷山", "岳麓山", "凤凰山", "天马山", "狮峰山", "大王山", "昭山"];
const DIMENSIONS = ["约束", "连接", "资源", "业态", "反馈", "产业估值", "来源审核", "缺口分析", "空间可视化"];
const timeout = Number(process.env.KNOWLEDGE_SYNC_TIMEOUT_MS || 9000);
const clean = (value, max = 2000) => typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
const urlOf = (value) => {
  if (typeof value !== "string" || !value) return "";
  try { const u = new URL(value); return /^https?:$/.test(u.protocol) && !u.username && !u.password ? u.href : ""; } catch { return ""; }
};
const request = async (url, init = {}) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal, redirect: "error" });
    const text = await response.text();
    if (!response.ok) throw new Error(`${response.status} ${url}`);
    if (text.length > 4 * 1024 * 1024) throw new Error("response too large");
    return JSON.parse(text);
  } finally { clearTimeout(timer); }
};
const headers = { "content-type": "application/json", origin: BASE, "user-agent": "xiangjiang-data-knowledge-sync/1.0" };
const entry = (value, meta = {}) => {
  if (!value || typeof value !== "object") return [];
  const item = value;
  const title = clean(item.title || item.name || item.id || "知识条目", 160);
  const excerpt = clean(item.excerpt || item.body || item.snippet || item.text || item.answer || "");
  if (!excerpt) return [];
  return [{
    title,
    url: urlOf(item.url || item.sourceUrl || ""),
    body: excerpt,
    excerpt,
    source: clean(item.sourceType || item.source || meta.source || "团队知识库", 120),
    sourceType: clean(item.sourceType || meta.source || "团队知识库", 120),
    agent: meta.agent || clean(item.agent || item.id || "", 80),
    hill: meta.hill || clean(item.hill || item.place || "", 60),
    dimension: meta.dimension || clean(item.dimension || item.agentName || "", 80),
    objects: Array.isArray(item.objects) ? item.objects.slice(0, 12) : undefined,
  }];
};
const flattenConfig = (data, meta) => {
  const config = data?.state?.versions?.find?.((v) => v.id === data.state.active)?.config || data?.version?.config || data?.config || data;
  const materials = Array.isArray(config?.knowledge) ? config.knowledge : [];
  return materials.flatMap((material) => entry(material, meta));
};
async function syncAdmin(code) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  let response;
  try {
    response = await fetch(`${BASE}/agent-studio/api?team=1`, {
      method: "POST", headers, body: JSON.stringify({ action: "login", code }),
      signal: controller.signal, redirect: "error",
    });
  } finally { clearTimeout(timer); }
  if (!response.ok) throw new Error(`login ${response.status}`);
  const cookie = response.headers.getSetCookie?.()[0]?.split(";")[0] || response.headers.get("set-cookie")?.split(";")[0] || "";
  if (!cookie) throw new Error("login response did not include a session cookie");
  const result = [];
  for (const agent of DIMENSIONS) {
    const id = { "约束": "constraints", "连接": "connectivity", "资源": "resources", "业态": "business", "反馈": "feedback", "产业估值": "valuation", "来源审核": "audit", "缺口分析": "gaps", "空间可视化": "spatial" }[agent];
    if (!id) continue;
    try {
      const data = await request(`${BASE}/agent-studio/api?id=${id}&published=1`, { headers: { ...headers, cookie } });
      result.push(...flattenConfig(data, { agent: id, dimension: agent, source: "训练台已发布资料" }));
    } catch (error) { console.warn(`[sync] ${agent}: ${error.message}`); }
  }
  return result;
}
async function publicSearch(hill, dimension) {
  try {
    const data = await request(`${BASE}/atlas-api`, { method: "POST", headers, body: JSON.stringify({ action: "search", question: `${hill} ${dimension}`, places: [hill], role: "学术研究" }) });
    const parts = Array.isArray(data?.parts) ? data.parts : [];
    return parts.flatMap((part) => (Array.isArray(part?.hits) ? part.hits : []).flatMap((hit) => entry(hit, { hill, dimension, agent: part.id, source: "公开检索/待核" })));
  } catch (error) { console.warn(`[sync] ${hill} ${dimension}: ${error.message}`); return []; }
}
async function syncPublic() {
  const jobs = HILLS.flatMap((hill) => DIMENSIONS.map((dimension) => [hill, dimension]));
  const result = [];
  let cursor = 0;
  const workers = Array.from({ length: Math.min(6, jobs.length) }, async () => {
    while (cursor < jobs.length) {
      const job = jobs[cursor++];
      result.push(...await publicSearch(job[0], job[1]));
    }
  });
  await Promise.all(workers);
  return result;
}
const dedupe = (items) => {
  const map = new Map();
  for (const item of items) {
    const key = `${item.title}|${item.url}|${item.hill}|${item.dimension}|${item.excerpt.slice(0, 100)}`.replace(/\s+/g, "");
    if (key && !map.has(key)) map.set(key, item);
  }
  return [...map.values()].slice(0, 5000);
};
const main = async () => {
  const admin = process.env.STUDIO_ADMIN_CODE?.trim();
  const entries = admin ? await syncAdmin(admin) : await syncPublic();
  await mkdir(path.dirname(OUT), { recursive: true, mode: 0o700 });
  const output = { version: 1, syncedAt: new Date().toISOString(), base: BASE, mode: admin ? "admin" : "public", entries: dedupe(entries) };
  await writeFile(OUT, JSON.stringify(output, null, 2), { encoding: "utf8", mode: 0o600 });
  console.log(`[sync] wrote ${output.entries.length} entries to ${OUT} (${output.mode})`);
};
main().catch((error) => { console.error(`[sync] ${error.message}`); process.exitCode = 1; });
