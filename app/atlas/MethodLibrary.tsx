"use client";

import { useRef, useState } from "react";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { library, methods } from "@/src/design-pm/methods";
import styles from "./MethodLibrary.module.css";

// Plans can combine several methods or use a shorter name. Use only explicit
// names and recognized variants when marking a method as used in this run.
const aliases: Partial<Record<keyof typeof library, string[]>> = {
  verify: ["时效核验", "证据核验", "来源核查", "事实核查", "SIFT"],
  survey: ["现状梳理", "案头研究", "二手研究", "Desk Research"],
  observation: ["公共空间观察", "公共生活研究"],
  themes: ["主题分析法", "Thematic Analysis"],
  journey: ["用户旅程", "旅程图", "顾客旅程", "Journey Map"],
  empathy: ["同理心图", "移情图", "Empathy Map"],
  discover: ["重构问题", "问题重塑", "Reframing"],
  causes: ["问题树分析", "Problem Tree"],
  behaviour: ["COM-B"],
  system: ["系统设计", "系统性思维", "Systemic Design"],
  loops: ["因果循环图", "Causal Loop"],
  interests: ["利益相关者分析", "利益相关方地图", "利益相关方分析", "利益相关者映射", "Stakeholder Map"],
  assets: ["社区资产地图", "社区资产盘点", "ABCD"],
  codesign: ["参与式设计", "共创设计", "协同设计", "Co-design"],
  change: ["变化理论", "Theory of Change"],
  spiral: ["社会创新六阶段", "Social Innovation Spiral"],
  commons: ["公地治理", "共同资源治理", "公共资源治理"],
  diamond: ["双钻", "Double Diamond"],
  thinking: ["设计思维", "Design Thinking"],
  inclusive: ["包容设计", "Inclusive Design"],
  service: ["服务蓝图", "Service Blueprint"],
  model: ["商业模式画布", "Business Model Canvas"],
  storyboard: ["故事分镜", "Storyboard"],
  prototype: ["纸面原型", "低保真原型", "纸质原型", "原型制作", "Rapid Prototyping"],
  compare: ["多准则", "多标准决策", "多指标决策", "MCDA"],
  future: ["情景推演", "情景规划", "情境推演", "Scenario Planning"],
  backcast: ["未来逆推", "逆向推演", "Backcasting"],
  walkthrough: ["认知走查", "Cognitive Walkthrough"],
  premortem: ["事前验尸", "事前复盘", "Premortem"],
  test: ["反例验证", "反例审查", "负例分析", "Negative Case Analysis"],
};

const normalize = (value: string) => value.normalize("NFKC").toLowerCase().replace(/[\p{P}\p{Z}\s]/gu, "");
const groups = ["全部", ...new Set(methods.map(m => m.group))];
const catalog = Object.entries(library).map(([key, method]) => {
  const names = [method.name, ...(aliases[key as keyof typeof library] ?? [])].map(normalize);
  const fields = [...names, ...Object.values(method).map(normalize)];
  return { key, method, names, fields };
});

export default function MethodLibrary({ chosen }: { chosen: string }) {
  const [group, setGroup] = useState("全部");
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const selected = normalize(chosen);
  const terms = query.trim().split(/\s+/).map(normalize).filter(Boolean);
  const matches = catalog
    .filter(({ method, fields }) => (group === "全部" || method.group === group) &&
      terms.every(term => fields.some(field => field.includes(term))))
    .map(({ key, method, names }) => ({
      key, method,
      used: names.some(name => selected.includes(name)),
      titleMatch: terms.every(term => names.some(name => name.includes(term))),
    }))
    .sort((a, b) => Number(b.used) - Number(a.used) || Number(b.titleMatch) - Number(a.titleMatch));

  function clear() {
    setQuery("");
    input.current?.focus();
  }

  return <div className={styles.library}>
    {chosen.trim() && <div className={styles.current}>
      <strong>本轮采用</strong><span>{chosen}</span>
    </div>}
    <div className={styles.search}>
      <Search size={17} aria-hidden/>
      <input ref={input} type="text" value={query} aria-label="搜索设计方法"
        placeholder="搜索方法、适用场景或出处"
        onChange={e => setQuery(e.target.value)}/>
      {query && <button type="button" aria-label="清空搜索" onClick={clear}><X size={16}/></button>}
    </div>
    <div className={styles.groups} role="group" aria-label="按类别筛选">
      {groups.map(name => <button key={name} type="button" aria-pressed={group === name}
        onClick={() => setGroup(name)}>{name}</button>)}
    </div>
    <div className={styles.caption}>
      <span role="status" aria-live="polite">{matches.length} 种方法</span>
      {(group !== "全部" || query) &&
        <button type="button" onClick={() => { setGroup("全部"); clear(); }}>重置筛选</button>}
    </div>
    {matches.length === 0 && <p className={styles.empty}>没有匹配的方法，可以换个关键词或重置筛选。</p>}
    {matches.map(({ key, method: m, used }) =>
      <details key={key} className={styles.entry}>
        <summary>
          <span className={styles.title}>{m.name}
            {used && <small><Check size={12} strokeWidth={2.6} aria-hidden/>本轮采用</small>}
          </span>
          <span className={styles.category}>{m.group}</span>
          <ChevronDown className={styles.caret} size={16} aria-hidden/>
        </summary>
        <dl>
          <dt>适用场景</dt><dd>{m.why}</dd>
          <dt>具体做法</dt><dd>{m.how}</dd>
          <dt>交付物</dt><dd>{m.output}</dd>
          <dt>结束条件</dt><dd>{m.stop}</dd>
          <dt>出处</dt><dd className={styles.reference}>{m.source}</dd>
        </dl>
      </details>)}
  </div>;
}
