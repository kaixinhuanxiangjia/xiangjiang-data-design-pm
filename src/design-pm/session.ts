import { frame } from "./frame";
import { advance, begin, short, type Trace } from "./trace";
import type { PMEvent } from "./types";

export type RecordStep = { ms:number; event:PMEvent };
export type Recording = { model:string; events:RecordStep[] };
export type Study = { trace:Trace; steps:RecordStep[]; model:string; label:string };

export function fresh(question:string,clarification:string,model:string,label:string):Study {
  const context={question,clarification,frame:frame(question,clarification),sources:[]};
  return {trace:begin(context),steps:[],model,label};
}

export function progress(state:Study,step:RecordStep):Study {
  return {...state,trace:advance(state.trace,step.event),steps:[...state.steps,step]};
}

export function recorded(r: Recording, label:string):Study {
  if(r.events[0]?.event.type!=="context" || r.events.at(-1)?.event.type!=="done")
    throw Error("缺少完整的研究记录");
  const {question,clarification}=r.events[0].event.context;
  return r.events.reduce(progress,fresh(question,clarification,r.model,label));
}

export function describe(e:PMEvent,t:Trace):string {
  switch(e.type) {
    case "context": return e.context.sources.length
      ? "按研究范围选取了 "+e.context.sources.length+" 条资料摘录" : "未检索到对应资料";
    case "plan": return "PM 采用"+e.plan.method+"，安排 "+e.plan.tasks.length+" 项工作";
    case "start": {
      const task=t.plan?.tasks[e.index];
      const names=task?.depends.map(i=>t.plan!.tasks[i].role).join("、");
      return task?.role+(names?" 收到"+names+"的工作稿":" 开始独立分析");
    }
    case "paper": return t.plan?.tasks[e.index].role+" 已交付"+t.plan?.tasks[e.index].output;
    case "reviewing": return "PM 核对证据与结束条件";
    case "dispatch": return (e.reframe?"重新界定问题，":"")+"补派"+e.task.role+"。"+e.reason;
    case "done": return (short(t.context)?"直接答复":"完成评审")+"。"+e.review.decision;
    case "error": return e.message;
    case "usage": return "";
  }
}
export function elapsed(ms:number) {
  return Math.floor(ms/60000).toString().padStart(2,"0")+":"+Math.floor(ms/1000%60).toString().padStart(2,"0");
}

type Playback = {
  // A class presentation can stop between steps without starting a new request.
  gate:()=>Promise<void>|undefined;
  pace:number;
};
export async function replay(events:RecordStep[],signal:AbortSignal,send:(step:RecordStep)=>void,player?:Playback) {
  let previous=0;
  for (const [i,step] of events.entries()){
    signal.throwIfAborted();
    const usage=step.event.type==="usage";
    const delay = i===0 || usage ? 0 : player
      ? Math.min(2100,Math.max(step.event.type==="start"?280:700,(step.ms-previous)/player.pace))
      : Math.min(2000,Math.max(250,(step.ms-events[i-1].ms)/5));
    if (delay) await new Promise<void>((resolve,reject)=>{
      const cancel=()=>{clearTimeout(timer);reject(signal.reason);};
      const timer=setTimeout(()=>{signal.removeEventListener("abort",cancel);resolve();},delay);
      signal.addEventListener("abort",cancel,{once:true});
    });
    const gate=player?.gate();
    if(gate) await gate;
    signal.throwIfAborted();
    if(!usage) previous=step.ms;
    send(step);
  }
}
