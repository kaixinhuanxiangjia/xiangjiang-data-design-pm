import { readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { frame } from "@/src/design-pm/frame";
import { recorded, replay, type Recording } from "@/src/design-pm/session";
import { markdown } from "@/src/design-pm/trace";

function load(file:string): Recording {
  const raw=readFileSync("public/research/"+file+".json","utf8");
  expect(raw).not.toMatch(/\bsk-[a-z0-9_-]{10,}|bearer\s|authorization|"personal"|"account"|[?&](key|token)=/i);
  return JSON.parse(raw);
}
afterEach(()=>vi.useRealTimers());

it.each([
  ["yuelu-live",5,20865,true],
  ["yuelu-2035",4,17384,false],
] as const)("%s 按原事件交接，引用都能回查", (id,count,tokens,asked)=>{
  const recording=load(id);
  const {trace,steps}=recorded(recording,"DeepSeek 实跑记录");
  const {context,plan,review}=trace;
  expect(frame(context.question).ask!==undefined).toBe(asked);
  if(asked) expect(
    frame(context.question).choices.includes(context.clarification) ||
    /步行到江边/.test(context.clarification),
  ).toBe(true);
  expect(context.frame.ask).toBeUndefined();
  expect(trace.tokens).toBe(tokens);
  expect(plan?.tasks.length).toBe(count);
  expect(trace.running).toEqual([]);
  expect(review?.title).toBeTruthy();
  expect(context.sources).toHaveLength(7);
  const file=markdown(trace,"DeepSeek 实跑记录");
  const ids=context.sources.map(s=>s.id);
  for(const source of context.sources) expect(file).toContain("<"+source.url+">");
  for(const cite of review!.cites) expect(ids).toContain(cite);
  let ms=0;
  const finished=new Set<number>();
  let concurrent=0;
  let peak=0;
  for(const step of steps){
    expect(step.ms).toBeGreaterThanOrEqual(ms);
    ms=step.ms;
    const event=step.event;
    if(event.type==="start"){
      for(const idx of plan!.tasks[event.index].depends) expect(finished.has(idx)).toBe(true);
      peak=Math.max(peak,++concurrent);
    }
    if(event.type==="paper"){
      for(const cite of event.paper.cites) expect(ids).toContain(cite);
      finished.add(event.index);concurrent--;
    }
    if(event.type==="reviewing") expect(finished.size).toBe(count);
  }
  expect(peak).toBe(asked?2:1);
  expect(concurrent).toBe(0);
});

it("回放在下一事件前暂停，恢复后使用原始时间戳",async()=>{
  vi.useFakeTimers();
  const events=load("yuelu-live").events.slice(0,3);
  const {promise,resolve}=Promise.withResolvers<void>();
  const sent:number[]=[];
  const playback=replay(events,new AbortController().signal,s=>sent.push(s.ms),{pace:2,gate:()=>promise});
  await vi.advanceTimersByTimeAsync(5000);
  expect(sent).toEqual([]);
  resolve();
  await vi.advanceTimersByTimeAsync(5000);
  await playback;
  expect(sent).toEqual(events.map(s=>s.ms));
});
