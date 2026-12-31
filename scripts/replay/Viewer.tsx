import {useEffect,useRef,useState} from "react";
import {createRoot} from "react-dom/client";
import {ArrowRight,BookOpen,ChevronLeft,ChevronRight,Pause,Play,RotateCcw,X} from "lucide-react";
import ResearchGraph from "../../app/design-pm/ResearchGraph";
import Inspector from "../../app/design-pm/Inspector";
import type { NodeID } from "../../app/design-pm/Workflow";
import Findings from "../../app/atlas/Findings";
import MethodLibrary from "../../app/atlas/MethodLibrary";
import {describe,elapsed,fresh,progress,type Recording} from "../../src/design-pm/session";
import walk from "../../public/research/yuelu-live.json";
import overview from "../../public/research/yuelu-2035.json";
import "../../app/base.css";
import "../../app/design-pm/design-pm.css";
import s from "../../app/atlas/Workspace.module.css";
import "./offline.css";

// Rebuild every visible frame from the same events as the live graph. Moving
// the slider cannot issue a request. No API, map, profile or model client.
function frames(record: Recording){
  const initial=record.events[0].event;
  if(initial.type!=="context") throw Error("缺少案例开头");
  let study=fresh(initial.context.question,initial.context.clarification,record.model,"实跑回放");
  return record.events.flatMap(step=>{
    study=progress(study,step);
    return step.event.type==="usage"?[]:[{step,trace:study.trace}];
  });
}
const cases=[frames(walk as Recording),frames(overview as Recording)];
function Viewer(){
  const [example,setExample]=useState(0);
  const events=cases[example];
  const last=events.length-1;
  const [index,setIndex]=useState(last);
  const [play,setPlay]=useState(false);
  const [result,setResult]=useState(false);
  const [detail,setDetail]=useState<NodeID|"library">("pm");
  const ref=useRef<HTMLDialogElement>(null);
  const {trace,step}=events[index];
  const {question,clarification,frame}=trace.context;
  const method=trace.plan?.method??frame.methods.map(m=>m.name).join(" · ");
  const complete=events[last].trace;
  useEffect(()=>{
    if(!play || index===last) return;
    const next=events[index+1].step;
    const ms=Math.max(next.event.type==="start"?300:880,Math.min(2200,(next.ms-step.ms)/2));
    const timer=setTimeout(()=>setIndex(index+1),ms);
    return ()=>clearTimeout(timer);
  },[play,index,last,events,step]);
  function seek(i:number){setPlay(false);setResult(false);setIndex(i);}
  function showResult(){setPlay(false);setIndex(last);setResult(true);ref.current?.close();}
  function pick(id:NodeID|"library"){
    if(id==="answer"&&trace.review) return showResult();
    setPlay(false);setDetail(id);
    ref.current?.showModal();
    if(ref.current) ref.current.scrollTop=0;
  }
  const playing=play && index!==last;
  return <main className={s.shell}>
    <div className={s.workspace}>
      <header className={s.top}>
        <b className={s.brand}>湘江 2035</b>
        <nav className={s.nav}>
          <button aria-current={!result?"page":undefined} onClick={()=>setResult(false)}>研究图谱</button>
          <button aria-current={result?"page":undefined} onClick={showResult}>研究成果</button>
        </nav>
        <div className={s.tools}>
          <button onClick={()=>pick("library")} title="方法库" aria-label="方法库"><BookOpen/><span>方法库</span></button>
          <select className="case" aria-label="切换案例" value={example} onChange={e=>{
            const next=Number(e.target.value);setExample(next);setDetail("pm");seek(cases[next].length-1);
          }}>
            <option value={0}>居民步行 · 五岗协作</option>
            <option value={1}>山江联系 · 四岗接力</option>
          </select>
        </div>
      </header>
      {result?<Findings trace={complete} pick={pick} mode="DeepSeek 实跑 · 离线回放"/>:<>
        <div className={s.head}>
          <div className={s.headText}>
            <div className={s.meta}><b data-busy={playing}>离线回放 · DeepSeek</b>
              <button onClick={()=>pick("library")}>{method}</button></div>
            <h1 title={question}>{question}{clarification&&"　"+clarification}</h1>
          </div>
          <div className={s.actions}>
            <button className={s.outline} onClick={()=>{if(index===last)setIndex(0);setPlay(!playing);}}>
              {index===last?<RotateCcw/>:playing?<Pause/>:<Play/>}{index===last?"回放":playing?"暂停":"继续"}
            </button>
            <button className={s.primary} onClick={showResult}>成果<ArrowRight/></button>
          </div>
        </div>
        <div className={s.graph} key={example}>
          <ResearchGraph trace={trace} active={detail==="library"?"pm":detail} pick={pick}/>
        </div>
        <div className="timeline">
          <button aria-label="上一步" disabled={index===0} onClick={()=>seek(index-1)}><ChevronLeft/></button>
          <span>{index+1} / {events.length}</span>
          <button aria-label="下一步" disabled={index===last} onClick={()=>seek(index+1)}><ChevronRight/></button>
          <input type="range" min={0} max={last} value={index} aria-label="回放进度" onChange={e=>seek(Number(e.target.value))}/>
          <time>{elapsed(step.ms)}　{(trace.tokens??0).toLocaleString("en-US")} tokens</time>
          <p title={describe(step.event,trace)}>{describe(step.event,trace)}</p>
        </div>
      </>}
    </div>
    <dialog ref={ref} className={s.dialog} data-kind={detail==="library"?"methods":"detail"}
      onClick={e=>{if(e.target===e.currentTarget)ref.current?.close();}}>
      <div className={s.content}>
        <div className={s.title}><strong>设计方法库</strong>
          <button aria-label="关闭" onClick={()=>ref.current?.close()}><X size={17}/></button></div>
        {detail==="library"?<MethodLibrary chosen={method}/>:<div className={"dpm "+s.detail}>
          <Inspector trace={trace} active={detail} pick={pick} preview={false} searched loading={false}/>
        </div>}
      </div>
    </dialog>
  </main>;
}
createRoot(document.getElementById("root")!).render(<Viewer/>);
