"use client";

import { useEffect, useEffectEvent, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import { ArrowRight, BookOpen, Check, ChevronUp, Download, Globe2, History, Map as MapIcon, Maximize2, Minimize2, Plus, RotateCcw, Settings2, X, Terminal, Waypoints, FileText, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { frame } from "@/src/design-pm/frame";
import { examples } from "@/src/design-pm/examples";
import { describe, elapsed, type Study } from "@/src/design-pm/session";
import type { NodeID } from "../design-pm/Workflow";
import Connection from "../design-pm/Connection";
import Inspector from "../design-pm/Inspector";
import ResearchGraph from "../design-pm/ResearchGraph";
import "../design-pm/design-pm.css";
import Findings from "./Findings";
import MethodLibrary from "./MethodLibrary";
import MapBridge from "./MapBridge";
import { download, useStudy, type Access } from "./useStudy";
import s from "./Workspace.module.css";

type View="map"|"graph"|"result";
type Modal="history"|"methods"|"question"|"confirm"|"correct"|"connection"|"settings"|"detail";
type Props={
  local:boolean;hasMap:boolean;
  initial:{native:string;ask:string;fromHome:string;example:string;view:string};
};
const titles:Record<Modal,string>={
  history:"研究记录",methods:"设计方法库",question:"新研究",confirm:"设计 PM · 确认研究方向",
  correct:"设计 PM · 调整方向",connection:"连接个人模型",settings:"本机模型设置",detail:"查看研究详情",
};
const safe=(text:string)=>text.length<=480 && !/\bsk-[a-z0-9_-]{16,}/i.test(text);

export default function Workspace({local,hasMap,initial}:Props){
  const [access,setAccess]=useState<Access>(null);
  const [view,setView]=useState<View>("map");
  const [modal,setModal]=useState<Modal>();
  const [active,setActive]=useState<NodeID>("pm");
  const [draft,setDraft]=useState("");
  const [mapSeed,setMapSeed]=useState("");
  const [reply,setReply]=useState("");
  const [error,setError]=useState("");
  const [wide,setWide]=useState(false);
  const [expanded,setExpanded]=useState(false);
  const [panelWidth,setPanelWidth]=useState(720);
  const [collapsed,setCollapsed]=useState(false);
  const [mountains,setMountains]=useState<string[]>([]);
  const [webEnabled,setWebEnabled]=useState(true);
  const [modelChoice,setModelChoice]=useState("deepseek-chat");
  const [customModel,setCustomModel]=useState("");
  const [temperature,setTemperature]=useState(0.35);
  const dialog=useRef<HTMLDialogElement>(null);
  const {study,past,mode,ms,notice,play,stop,start,pause,paused}=useStudy(local,access);
  const busy=!!mode;
  const trace=study?.trace;
  const plan=trace?.plan;
  const question=trace?.context.question || "";
  const complete=!!trace?.review;
  const f=frame(draft);
  const lookup=study?.label==="仅查资料";
  const isPlay=mode==="play";
  const trial=study?.label==="预写教学案例";
  const rows=study?.steps.filter(step=>step.event.type!=="usage")??[];
  const last=rows.at(-1);
  const status=notice||trace?.error||(lookup && !busy?"已检索。点击资料查看摘录，或接入模型继续研究。":
    last && trace?describe(last.event,trace):isPlay?"读取研究记录…":"正在按地点与方向查找资料…");

  function show(m?:Modal){
    setError("");setModal(m);
  }
  function navigate(v:View|"history"){
    if(v==="history" || (v==="graph"&&!study&&!busy)) return show("history");
    setView(v);show();setWide(false);
  }
  function pick(node:NodeID){
    if(node==="answer"&&complete) return navigate("result");
    setActive(node);show("detail");
  }
  function playback(item:string|Study, target?:View){
    if(busy) return;
    setActive("pm");setExpanded(false);show();setWide(false);
    setView(target??"graph");
    void play(item,!!target);
  }
  function launch(q:string,clarification="",sourcesOnly=false,scope=mountains){
    if(busy) return;
    if(!safe(q)||!safe(clarification)||!q.trim()){
      setError("请把问题控制在 480 字内，且不要在这里输入密钥。");return;
    }
    setDraft(q);setReply(clarification);
    if(!local&&!access&&!sourcesOnly) { show("connection");return; }
    setActive("pm");setExpanded(false);show();setWide(false);setView("graph");
    void start(q,clarification,sourcesOnly,scope,webEnabled,{model:modelChoice,temperature});
  }
  function compose(value=""){
    if(busy) return navigate("graph");
    setDraft(value);setReply("");show("question");
  }
  function submit(value:string, scope:string[] = mountains){
    if(busy) return navigate("graph");
    setMountains(scope);
    const q=value.trim();
    if(!safe(q)||!q){
      compose("");
      setError("请输入 1–480 字的研究问题，请勿填写密钥。");return;
    }
    setDraft(q);setReply("");
    if(frame(q).ask) show("confirm");
    else launch(q,"",false,scope);
  }
  const focusMountain = (name:string) => {
    if(typeof window !== "undefined") window.dispatchEvent(new CustomEvent("xj-focus-mountain",{detail:name}));
  };

  // Consume a one-time, same-tab form submission. A URL alone can only open a
  // draft or replay, never execute a paid request (including on refresh).
  const enter=useEffectEvent(()=>{
    if(initial.example){
      playback(initial.example,initial.view==="result"?"result":initial.view==="graph"?"graph":undefined);
      return;
    }
    if(initial.fromHome){
      let q="";
      try {
        const raw=sessionStorage.getItem("xj-pm-request");
        const input=JSON.parse(raw??"null");
        if(input?.id===initial.fromHome){
          sessionStorage.removeItem("xj-pm-request");
          if(typeof input.q==="string" && Math.abs(Date.now()-input.time)<60000) q=input.q;
        }
      } catch { /* A blocked storage area leaves a blank draft. */ }
      history.replaceState(null,"","/atlas");
      if(q && safe(q)) {setMapSeed(q);submit(q);} else compose();
    } else if(initial.ask) compose(safe(initial.ask)?initial.ask:"");
  });
  useEffect(()=>{
    const timer=setTimeout(enter,0);
    return ()=>clearTimeout(timer);
  },[initial.fromHome,initial.ask,initial.example,initial.view]);
  useEffect(()=>{
    const el=dialog.current;
    if(!el) return;
    if(modal){
      if(!el.open) el.showModal();
      el.scrollTop=0;
      el.querySelector<HTMLElement>("[data-focus]")?.focus();
    }else el.close();
  },[modal]);

  const cost=local?"本机 DeepSeek 按量计费":access?"使用个人模型，按量计费":"可先免费查资料";
  const charge=cost+(local||access?"，每题最多 9 次调用。":"。");
  const label=study ? (isPlay?(paused?"已暂停 · ":"加速回放 · "):"")+
    (study.label==="实时研究" && complete?"本次研究":study.label):"研究图谱";
  return <main className={s.shell}>
    <MapBridge local={local} personal={!!access} hasMap={hasMap} native={initial.native} busy={busy}
      current={mapSeed} hidden={false} panelOpen={view!=="map"} hasReport={complete} hasRun={!!study}
      submit={submit} onMountains={setMountains} open={navigate}/>
    {view!=="map" && <div className={s.workspace} style={{"--panel-width":`${panelWidth}px`} as CSSProperties} data-collapsed={collapsed || undefined}>
      {!collapsed && <div className={s.resizeHandle} role="separator" aria-label="调整研究面板宽度" onPointerDown={e=>{
        e.currentTarget.setPointerCapture(e.pointerId);
        const move=(ev:PointerEvent)=>setPanelWidth(Math.max(380,Math.min(Math.round(window.innerWidth*.85),ev.clientX-18)));
        const end=()=>{window.removeEventListener("pointermove",move);window.removeEventListener("pointerup",end);};
        window.addEventListener("pointermove",move);window.addEventListener("pointerup",end,{once:true});
      }} />}
      {collapsed && <button className={s.reopen} onClick={()=>setCollapsed(false)} aria-label="展开研究面板"><PanelLeftOpen/>研究</button>}
      {!collapsed && <>
      {!wide && <header className={s.top}>
        <Link className={s.brand} href="/">湘江 2035</Link>
        <div className={s.panelTabs} role="tablist" aria-label="研究面板">
          <button role="tab" onClick={()=>navigate("map")}><MapIcon/>地图</button>
          <button role="tab" aria-selected={view==="graph"} onClick={()=>navigate("graph")}><Waypoints/>图谱</button>
          <button role="tab" disabled={!complete} aria-selected={view==="result"} onClick={()=>navigate("result")}><FileText/>成果</button>
          <button role="tab" aria-selected={expanded} onClick={()=>setExpanded(true)}><Terminal/>日志</button>
          <button role="tab" onClick={()=>trace ? pick("sources") : show("history")}><BookOpen/>资料</button>
        </div>
        <div className={s.tools}>
          <button title={webEnabled?"关闭联网增强检索":"开启联网增强检索"} aria-label="联网增强检索" aria-pressed={webEnabled} onClick={()=>setWebEnabled(value=>!value)}><Globe2/><span>{webEnabled?"联网":"本地"}</span></button>
          {local && <button title="本机模型设置" aria-label="本机模型设置" onClick={()=>show("settings")}><Settings2/><span>模型</span></button>}
          <button title="设计方法库" aria-label="设计方法库" onClick={()=>show("methods")}><BookOpen/><span>方法库</span></button>
          <button title="研究记录" aria-label="研究记录" onClick={()=>show("history")}><History/><span>研究记录</span></button>
          <button title="导出 Markdown" aria-label="导出 Markdown" onClick={()=>study&&download(study)} disabled={!study||busy}><Download/><span>导出</span></button>
          <button className={s.primary} disabled={busy} title="新研究" aria-label="新研究" onClick={()=>compose()}><Plus/><span>新研究</span></button>
          <button title="收起研究面板" aria-label="收起研究面板" onClick={()=>setCollapsed(true)}><PanelLeftClose/></button>
        </div>
      </header>}
      {view==="result" && complete && trace && <Findings trace={trace} mode={label} pick={pick} focusMountain={focusMountain}/>} 
      {(view==="graph" || !complete) && <>
        <div className={s.head}>
          <div className={s.headText}>
            <div className={s.meta}>
              <b data-busy={busy} data-failed={!!trace?.error}>{label}</b>
              {trace && <button onClick={()=>show("methods")}>{plan?.method??trace.context.frame.methods.map(m=>m.name).join(" · ")}</button>}
              {plan && trace && <span>{Object.keys(trace.papers).length} / {plan.tasks.length} 已交稿</span>}
            </div>
            <h1 title={question}>{trace?.context.clarification
              ? trace.context.clarification+"　·　"+question : question||"研究图谱"}</h1>
          </div>
          <div className={s.actions}>
            {isPlay && <button className={s.primary} onClick={pause}>{paused?"继续":"暂停"}</button>}
            {busy?<button className={s.outline} disabled={isPlay&&!study} onClick={stop}>{isPlay?"跳至结尾":"停止"}</button>:
              complete?<><button className={s.outline} onClick={()=>study&&playback(study)} title="重播本轮研究" aria-label="重播本轮研究"><RotateCcw/><span>回放</span></button>
              <button className={s.primary} onClick={()=>navigate("result")}>查看成果<ArrowRight/></button></>:
              lookup?<button className={s.outline} onClick={()=>launch(question,trace?.context.clarification)}>继续研究</button>:
              <button className={s.outline} onClick={()=>compose(question)}>调整问题</button>}
            <button className={s.expand} aria-label={wide?"退出全屏图谱":"全屏图谱"} title={wide?"退出全屏图谱":"全屏图谱"} onClick={()=>setWide(!wide)}>
              {wide?<Minimize2/>:<Maximize2/>}
            </button>
          </div>
        </div>
        <div className={s.graph}>
          {trace && <ResearchGraph trace={trace} active={active} pick={pick}/>}
          {!trace && <div className={s.loading}>{status}</div>}
          {lookup && !busy && <button className={s.sources} onClick={()=>pick("sources")}>查看 {trace?.context.sources.length} 条资料</button>}
        </div>
        <footer className={s.foot}>
          <button className={s.logToggle} aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>
            <Terminal/><b>任务日志</b>
            <span className={s.line} data-error={!!trace?.error||!!notice} role="status" title={status}>{status}</span>
            <span className={s.metrics}>
              {isPlay&&"回放 · "}{!trial&&elapsed(ms)}
              {trace?.tokens!==undefined && "　"+trace.tokens.toLocaleString("en-US")+" tokens"}
            </span>
            <ChevronUp/>
          </button>
          {expanded && trace && <ol className={s.log}>
            {[...rows].reverse().map(({ms,event},i)=>{
              const node=event.type==="start"||event.type==="paper"?event.index:event.type==="done"?"answer":
                event.type==="reviewing"?"check":event.type==="context"?"sources":"pm";
              return <li key={rows.length-i}><time>{trial?"示例":elapsed(ms)}</time>
                <button onClick={()=>pick(node)}>{describe(event,trace)}</button></li>;
            })}
            {trace.context.clarification&&<li><time>提问</time><button onClick={()=>pick("pm")}>
              {frame(question).ask}　{trace.context.clarification}</button></li>}
          </ol>}
        </footer>
      </>}
      </>}
    </div>}
    <dialog className={s.dialog} data-kind={modal} ref={dialog} aria-label={modal&&titles[modal]}
      onCancel={()=>show()} onClick={e=>{if(e.target===e.currentTarget)show();}}>
      <div className={s.content}>
        <div className={s.title}>
          <strong>{modal&&titles[modal]}</strong>
          <button aria-label="关闭" onClick={()=>show()}><X size={18}/></button>
        </div>
        {modal==="detail" && trace && <div className={"dpm "+s.detail}>
          <Inspector trace={trace} active={active} pick={pick} preview={!!lookup} loading={mode==="lookup"} searched={true}/>
        </div>}
        {modal==="methods" && <MethodLibrary chosen={plan?.method??trace?.context.frame.methods.map(m=>m.name).join("、")??""}/>}
        {modal==="history" && <div className={s.history}>
          <p>回放不调用模型。当前页面保留最近 10 份完整研究，刷新前可导出。</p>
          {busy && <button className={s.item} onClick={()=>navigate("graph")}>返回当前研究<ArrowRight/></button>}
          {past.map((entry,i)=><button key={i} className={s.item} disabled={busy} onClick={()=>playback(entry,"result")}>
            <span><small>本次研究　{entry.model} · {elapsed(entry.steps.at(-1)?.ms??0)}</small>
              {entry.trace.context.question}{entry.trace.context.clarification&&"　"+entry.trace.context.clarification}</span><ArrowRight/>
          </button>)}
          <button className={s.item} disabled={busy} onClick={()=>playback("yuelu-live")}>
            <span><small>DeepSeek 实跑 · 一次确认 · 五岗协作</small>居民从岳麓山脚走到湘江边，哪里可能遇到困难？</span><ArrowRight/>
          </button>
          <button className={s.item} disabled={busy} onClick={()=>playback("yuelu-2035")}>
            <span><small>DeepSeek 实跑 · 直接研究 · 四岗接力</small>2035 年，岳麓山与湘江如何连接市民的日常生活？</span><ArrowRight/>
          </button>
          {examples.map(ex=><button className={s.item} key={ex.id} disabled={busy} onClick={()=>playback(ex.id)}>
            <span><small>预写案例 · {ex.name}</small>{ex.question}</span><ArrowRight/>
          </button>)}
          <div className={s.row}><button className={s.outline} onClick={()=>show("methods")}>设计方法库</button>
            {local ? <button className={s.outline} disabled={busy} onClick={()=>show("settings")}>模型设置</button> : <button className={s.outline} disabled={busy} onClick={()=>{setDraft("");setReply("");show("connection");}}>模型设置</button>}
            <button className={s.primary} disabled={busy} onClick={()=>compose()}>新研究</button></div>
        </div>}
        {modal==="question" && <form className={s.ask} onSubmit={e=>{e.preventDefault();submit(draft);}}>
          <textarea data-focus aria-label="研究问题" maxLength={480} placeholder="关于湘江，你想了解什么？" required rows={3} value={draft} onChange={e=>setDraft(e.target.value)}/>
          <button className={s.outline} type="button" onClick={()=>show(local?"settings":"connection")}>模型设置</button>
          <div className={s.row}><p>{charge}</p><button className={s.primary} disabled={!draft.trim()}>开始研究<ArrowRight/></button></div>
        </form>}
        {modal==="confirm" && <div className={s.ask}>
          <p>{draft}</p><h2>{f.ask}</h2>
          <div className={s.row}>
            <button className={s.outline} onClick={()=>show("correct")}>不是，我来补充</button>
            <button data-focus className={s.primary} onClick={()=>launch(draft,f.choices[0])}><Check/>是，开始研究</button>
          </div><p>{charge}</p>
        </div>}
        {modal==="correct" && <form className={s.ask} onSubmit={e=>{e.preventDefault();launch(draft,reply.trim());}}>
          <p>{draft}</p>
          <textarea data-focus required aria-label="实际想研究的方向" value={reply} onChange={e=>setReply(e.target.value)} maxLength={480} rows={3} placeholder="用一句话说明你想研究的方向…"/>
          <div className={s.row}><p>{charge}</p><button className={s.primary} disabled={!reply.trim()}>按这个方向研究<ArrowRight/></button></div>
        </form>}
        {modal==="settings" && <div className={s.ask}>
          <h2>本机 DeepSeek</h2>
          <p>密钥继续由本机启动配置读取，不会显示在页面。这里可以切换模型和分析温度。</p>
          <label>模型
            <select value={modelChoice === "deepseek-chat" || modelChoice === "deepseek-reasoner" || modelChoice === "deepseek-flash" ? modelChoice : "custom"}
              onChange={e=>setModelChoice(e.target.value === "custom" ? customModel : e.target.value)}>
              <option value="deepseek-chat">deepseek-chat · 通用分析</option>
              <option value="deepseek-reasoner">deepseek-reasoner · 深度推理</option>
              <option value="deepseek-flash">deepseek-flash · 快速响应</option>
              <option value="custom">自定义模型 ID</option>
            </select>
          </label>
          {(modelChoice !== "deepseek-chat" && modelChoice !== "deepseek-reasoner" && modelChoice !== "deepseek-flash") &&
            <label>自定义模型 ID<input value={modelChoice} maxLength={160} onChange={e=>{setCustomModel(e.target.value);setModelChoice(e.target.value);}} placeholder="例如 deepseek-chat" /></label>}
          <label>温度　{temperature.toFixed(2)}
            <input type="range" min="0" max="1" step="0.05" value={temperature} onChange={e=>setTemperature(Number(e.target.value))}/>
          </label>
          <p>分析题建议 0.35，设计策划题可提高到 0.60。reasoner 会优先使用模型自身的推理设置。</p>
          <div className={s.row}><button className={s.primary} onClick={()=>show()}>保存设置</button></div>
        </div>}
        {!local && <div className={s.ask} hidden={modal!=="connection"}>
          <p>{draft}</p>
          <Connection onChange={setAccess} busy={busy}/>
          {draft.trim()?<div className={s.row}>
            <button className={s.outline} onClick={()=>launch(draft,reply,true)}>仅查资料 · 免费</button>
            <button className={s.primary} disabled={!access} onClick={()=>launch(draft,reply)}>使用个人模型研究</button>
          </div>:<button className={s.primary} onClick={()=>compose()}>返回提问</button>}
        </div>}
        {error&&<p className={s.error} role="alert">{error}</p>}
      </div>
    </dialog>
  </main>;
}
