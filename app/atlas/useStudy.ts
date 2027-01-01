"use client";
import { useEffect, useRef, useState } from "react";
import type { Personal } from "@/src/agent-studio/personal";
import { examples } from "@/src/design-pm/examples";
import { demo, run } from "@/src/design-pm/runner";
import {
  fresh, progress, recorded, replay, type Recording, type RecordStep, type Study,
} from "@/src/design-pm/session";
import { receive, markdown } from "@/src/design-pm/trace";
import type { PMEvent } from "@/src/design-pm/types";

export type Access = {account:string;personal:Personal} | null;
const HISTORY_KEY = "xiangjiang2035.design-pm.history.v1";
type Job = {mode:"live"|"play"|"lookup"; controller:AbortController; final?:Study;
  hold?:Promise<void>;resume?:()=>void};

async function example(id:string, signal:AbortSignal) {
  if (id === "yuelu-live" || id==="yuelu-2035") {
    const res=await fetch("/research/"+id+".json",{signal});
    if(!res.ok) throw Error("案例未找到");
    return recorded(await res.json() as Recording,"DeepSeek 实跑记录");
  }
  const ex=examples.find(item=>item.id===id);
  if(!ex) throw Error("案例未找到");
  let study=fresh(ex.question,ex.clarification,"","预写教学案例");
  await run({...study.trace.context,sources:ex.sources},demo(ex,signal,0),signal,event=>{
    study=progress(study,{ms:study.steps.length*1900,event});
  });
  return study;
}

export function download(study:Study) {
  const label = [study.label,study.model].filter(Boolean).join(" · ");
  const url=URL.createObjectURL(new Blob([markdown(study.trace,label)],{type:"text/markdown;charset=utf-8"}));
  const link=document.createElement("a");
  link.href=url;link.download="湘江2035-"+(study.trace.review?.title||"研究记录").replace(/[<>:"/\\|?*]/g,"").slice(0,48)+".md";
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),15000);
}

export function useStudy(local:boolean,access:Access) {
  const [study,setStudy]=useState<Study>();
  const [past,setPast]=useState<Study[]>(()=>{
    if(typeof window==="undefined") return [];
    try {
      const raw=localStorage.getItem(HISTORY_KEY);
      const parsed=raw ? JSON.parse(raw) as Study[] : [];
      return Array.isArray(parsed) ? parsed.slice(0,10) : [];
    } catch { return []; }
  });
  const [mode,setMode]=useState<Job["mode"]>();
  const [notice,setNotice]=useState("");
  const [clock,setClock]=useState(0);
  const [paused,setPaused]=useState(false);
  const job=useRef<Job|null>(null);
  const persist = (items:Study[]) => {
    const next=items.slice(0,10);
    try { localStorage.setItem(HISTORY_KEY, JSON.stringify(next)); } catch { /* unavailable storage does not block a run */ }
    void fetch("/design-pm-history", { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(next) }).catch(()=>{});
  };
  useEffect(()=>{
    let active=true;
    void fetch("/design-pm-history", { cache:"no-store" }).then(res=>res.ok?res.json():[]).then((data:unknown)=>{
      if(active && Array.isArray(data) && data.length) {
        const parsed=data as Study[];
        setPast(parsed.slice(0,10));
        try { localStorage.setItem(HISTORY_KEY, JSON.stringify(parsed.slice(0,10))); } catch { /* ignore */ }
      }
    }).catch(()=>{});
    return ()=>{active=false;};
  },[]);
  useEffect(()=>()=>{job.current?.controller.abort();job.current?.resume?.();job.current=null;},[]);
  useEffect(()=>{
    if(mode!=="live" && mode!=="lookup") return;
    const begin=performance.now();
    const t=setInterval(()=>setClock(performance.now()-begin),500);
    return ()=>clearInterval(t);
  },[mode]);

  function begin(mode:Job["mode"]) {
    if(job.current) return;
    const j:Job={mode,controller:new AbortController()};
    job.current=j;
    setMode(mode);setClock(0);setNotice("");
    return j;
  }
  function end(j:Job) {
    if(job.current===j){ j.resume?.();job.current=null;setMode(undefined);setPaused(false); }
  }

  function pause(){
    const j=job.current;
    if(j?.mode!=="play") return;
    if(j.hold) {
      j.resume?.();j.hold=undefined;j.resume=undefined;
    } else {
      j.hold=new Promise<void>(resolve=>{j.resume=resolve;});
    }
    setPaused(!!j.hold);
  }

  function stop() {
    const j=job.current;
    if(!j) return;
    j.controller.abort();
    end(j);
    if(j.mode==="play") {
      if(j.final) setStudy(j.final);
      return;
    }
    setStudy(s=>s && !s.trace.review ? progress(s,{ms:clock,event:{type:"error",message:
      j.mode==="live"?"研究已停止，已发出的请求可能计费。":"已停止检索。"}}) : s);
  }

  async function start(question:string,clarification:string,lookup=false,mountains:string[] = [], enhanced=true,
    settings:{model?:string;temperature?:number} = {}) {
    if(!lookup && !local && !access) return;
    const j=begin(lookup?"lookup":"live");
    if(!j) return;
    const model=lookup?"":local?"deepseek-chat":access!.personal.model;
    let current=fresh(question,clarification,model,lookup?"仅查资料":"实时研究");
    setStudy(current);
    const then=performance.now();
    const send=(event:PMEvent)=>{
      if(job.current!==j) return;
      current=progress(current,{ms:Math.round(performance.now()-then),event});
      if(event.type==="done" && event.review.decision.includes("未调用模型") && current.trace.tokens===undefined)
        current={...current,model:"未调用模型"};
      setStudy(current);
      if(event.type==="done") {
        const complete=current;
        setPast(s=>{const next=[complete,...s].slice(0,10);persist(next);return next;});
      }
    };
    try {
      const action=lookup?"pm-sources":local?"pm-local":"design-pm";
      const response=await fetch("/atlas-api",{
        method:"POST",cache:"no-store",signal:j.controller.signal,
        headers:{"Content-Type":"application/json"},
        body:JSON.stringify({action,question,clarification,mountains,includeExamples:true,
          includeClassics:enhanced, webSearch:enhanced, teamSearch:enhanced,
          ...(local ? settings : {}),
          ...(action==="design-pm"?access:{})}),
      });
      if(lookup){
        const data=await response.json();
        if(!response.ok || !data.context) send({type:"error",message:data.error||"资料检索失败。"});
        else send({type:"context",context:data.context});
      }else await receive(response,send);
    } catch {
      send({type:"error",message:"连接中断，已保留收到的工作稿。请检查本地服务和网络。"});
    } finally {end(j);}
  }

  async function play(item:string|Study, instant=false) {
    const j=begin("play");
    if(!j) return;
    if(typeof item==="string") setStudy(undefined);
    const signal=j.controller.signal;
    try {
      const final=typeof item==="string"?await example(item,signal):item;
      if(job.current!==j) return;
      j.final=final;
      if(!instant) {
        const ctx=final.trace.context;
        let next=fresh(ctx.question,ctx.clarification,final.model,final.label);
        setStudy(next);
        await replay(final.steps,signal,(step:RecordStep)=>{
          next=progress(next,step);
          setStudy(next);
        },{pace:2,gate:()=>j.hold});
      }
      if(job.current===j) setStudy(final);
    } catch {
      if(job.current===j) setNotice("回放记录暂时无法读取，请从研究记录重新选择。");
    } finally {end(j);}
  }
  const ms=mode==="live"||mode==="lookup"?clock:study?.steps.at(-1)?.ms??0;
  return {study,past,mode,notice,ms,stop,start,play,pause,paused};
}

