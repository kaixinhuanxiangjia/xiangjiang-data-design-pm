"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ranges } from "@/src/agent-studio/mountains";
import HomeTerrain from "../home-terrain";
import "./map.css";

type Props = {
  local: boolean; personal:boolean; hasMap:boolean; native:string; busy:boolean; hidden:boolean;
  current:string; hasReport:boolean; hasRun:boolean;
  submit:(question:string)=>void; open: (page:"graph"|"result"|"history")=>void;
};

// The map is a standalone HTML distribution built by the companion project.
// Keep its existing controls, engine and scene alive as the research view changes.
const embeddedCSS = `
  .xpm-line{display:flex;gap:10px;align-items:center;margin-top:12px;padding:10px 0 0;border-top:1px solid var(--edge2);font-size:12px}
  #question .xpm-line button{display:flex;align-items:center;gap:5px;font:inherit;background:none;padding:0;color:color-mix(in srgb,var(--accent) 40%,var(--fg));white-space:nowrap}
  #question .xpm-line button:hover {color:var(--fg)}
  .xpm-line button:last-child{margin-left:auto}
  .xpm-line span{color:var(--muted);line-height:1.5}
  .xpm-line b{width:6px;height:6px;border-radius:50%;background:currentColor}
  nav .xpm-tab[disabled]{opacity:.52;cursor:default}
  .xpm-tab[data-live="yes"]::before{content:"";display:inline-block;vertical-align:middle;margin-right:5px;background:var(--accent);width:6px;height:6px;border-radius:50%}
  @media(max-width:1120px){nav .xpm-tab:last-child{display:none}}
  @media(max-width:760px){.xpm-line{flex-wrap:wrap;gap:6px 12px}.xpm-line span{order:3;width:100%;font-size:11px}}
`;

export default function MapBridge(props:Props) {
  const {current:question,native}=props;
  const target = useRef<HTMLIFrameElement>(null);
  const [doc,setDoc] = useState<Document|null>(null);
  const [classic,setClassic] = useState(false);
  const [fallback,setFallback] = useState(!props.hasMap);
  const [source,setSource] = useState("");
  const latest = useRef(props);
  useEffect(()=>{ latest.current=props; },[props]);
  useEffect(()=>{
    const q = props.native ? "?q="+encodeURIComponent(props.native) : "";
    const hash = window.location.hash === "#design" ? "#design" : "";
    queueMicrotask(()=>setSource("/atlas/index.html"+q+hash));
  },[props.native]);

  useEffect(()=>{
    if(!doc) return;
    const form=doc.querySelector<HTMLFormElement>("#question");
    const field=form?.querySelector("textarea");
    const nav=doc.querySelector("header nav");
    if(!form || !field || !nav) {queueMicrotask(()=>setFallback(true));return;}
    const el=(parent:Element,tag:string,cls:string)=>{
      const part=doc.createElement(tag);part.className=cls;parent.append(part);return part;
    };
    const style=el(doc.head,"style","");
    style.textContent=embeddedCSS;
    const holder=el(form,"div","xpm-line");
    const button=(parent:Element,txt:string,fn:()=>void)=>{
      const b=el(parent,"button","xpm-tab") as HTMLButtonElement;
      b.type="button";b.textContent=txt;b.onclick=ev=>{ev.stopPropagation();fn();};return b;
    };
    const switcher = button(holder,classic?"地图原模式 ▾":"设计 PM ▾",()=>setClassic(!classic));
    switcher.title=classic?"切换为设计 PM 调度":"切换回原来的地图研究";
    switcher.prepend(doc.createElement("b"));
    el(holder,"span","").textContent=classic?"保留原有地图研究流程":props.local||props.personal?
      (props.local?"DeepSeek":"个人模型")+" · 按量计费，最多 9 次调用":"按题选用方法和岗位";
    button(holder,"研究记录",()=>latest.current.open("history"));
    const graph=button(nav,"研究图谱",()=>latest.current.open("graph"));
    graph.dataset.live=props.busy?"yes":"no";
    const answer=button(nav,"研究成果",()=>latest.current.open("result"));
    answer.disabled=!props.hasReport;
    const send=(ev:Event)=>{
      if(ev.target!==form || classic) return;
      ev.preventDefault();ev.stopImmediatePropagation();
      const text=field.value.trim();
      if(!text) {field.focus();return;}
      const where=doc.querySelector("#where")?.parentElement?.title;
      const hasPlace = /黑[麋糜]峰|爱晚亭|岳麓书院|沿岸|沿江|座山|全域/.test(text) ||
        Object.values(ranges).some(m=>text.match(m.names));
      const q=where && !hasPlace && !/选择地点/.test(where) ? where+"，"+text : text;
      latest.current.submit(q);
    };
    doc.addEventListener("submit",send,true);
    // Preserve the map's public study, design, survey and account dialogs.
    const toTop=(ev:Event)=>{
      const a=(ev.target as Element)?.closest?.('a[href^="/"]');
      if(a && a.getAttribute("target")!=="_blank")a.setAttribute("target","_top");
    };
    doc.addEventListener("click",toTop,true);
    return ()=>{doc.removeEventListener("submit",send,true);doc.removeEventListener("click",toTop,true);
      for(const el of [style,holder,graph,answer])el.remove();};
  },[doc,classic,props.local,props.personal,props.busy,props.hasReport]);

  useEffect(()=>{
    if (!doc || !question || native || classic) return;
    const field = doc.querySelector<HTMLTextAreaElement>("#question textarea");
    // The bundled map starts with its own pre-filled example. Replace it once
    // on entry, but never replace a user's edits or a deliberately cleared field.
    if(field && field.value===field.defaultValue && field.value!==question){
      field.value=question;
      field.dispatchEvent(new Event("input",{bubbles:true}));
    }
  },[question,native,doc,classic]);

  return <div className="xp-map" aria-hidden={props.hidden} inert={props.hidden}>
    {!fallback && source && <iframe ref={target} src={source} title="湘江三维地图"
      onLoad={()=>{const d=target.current?.contentDocument;if(d && d.URL!=="about:blank") setDoc(d);}}/>}
    {fallback && <div className="xp-fallback">
      <HomeTerrain/>
      <section>
        <Link href="/">湘江 2035</Link>
        <h1>关于湘江，你想了解什么？</h1>
        <form onSubmit={ev=>{ev.preventDefault();props.submit(String(new FormData(ev.currentTarget).get("q")).trim());}}>
          <input name="q" aria-label="研究问题" required maxLength={480} defaultValue={props.current || props.native}
          placeholder="输入研究问题…"/><button>开始研究</button>
        </form>
        <p>独立地图未就绪，当前使用大王山地形预览。{props.local?"DeepSeek 按量计费，至多 9 次。":""}</p>
        <button onClick={()=>props.open("history")}>研究记录</button>
      </section>
    </div>}
    {props.hasRun && !props.hidden && <button className="xp-return" onClick={()=>props.open(props.hasReport?"result":"graph")}>
      {props.busy?"查看正在进行的研究":props.hasReport?"回到研究成果":"回到研究图谱"} ↗</button>}
  </div>;
}
