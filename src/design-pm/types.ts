// Shared contract. Only data safe to show in the reader's browser belongs here.
export type Level = "事实" | "现状" | "研究" | "设计";
export type Frame = {
  level: Level;
  intent: string;
  assumption: string;
  ask?: string;
  choices: string[];
  goal: string;
  methods: { name: string; why: string }[];
  stop: string;
  directions: { id: string; name: string; reason: string }[];
};
export type Task = {
  role: string; group: "研究" | "设计" | "评估";
  job: string; output: string; depends: number[]; // 0-based, prior entries only
};
export type Plan = {
  question: string; strategy: string; method: string; why: string; stop: string; tasks: Task[];
};
export type Evidence = {id: string; title: string; url: string; excerpt: string; direction: string; sourceType?: "本地史料/知识库" | "团队公开库" | "联网检索"};
export type Paper = { text: string; cites: string[] };
export type Revision = {
  originalQuestion: string;
  decision: string;
  reason: string;
  reframe?: string;
};
export type Review = {
  decision: string; title: string; answer: string;
  sections: { name: string; text: string }[];
  gaps: string[]; cites: string[];
  dispatch?: Task & {reason:string; reframe?: string};
};
export type Context = {
  question: string; clarification: string; frame: Frame; sources: Evidence[];
  places?: string[];
  sourceNote?: string;
};
export type Example = {
  id:string; name:string; question:string; clarification:string;
  sources:Evidence[]; plan:Plan; papers:Paper[]; review: Review;
  extra?: {task:Task; reason:string; decision:string; paper:Paper; reframe?: string};
};
export type PMEvent =
  | {type:"context"; context:Context}
  | {type:"usage"; tokens:number}
  | {type:"plan"; plan:Plan}
  | {type:"start"; index:number}
  | {type:"paper"; index:number; paper:Paper}
  | {type:"reviewing"}
  | {type:"dispatch"; task:Task; reason:string; decision:string; reframe?: string}
  | {type:"done"; review:Review}
  | {type:"error"; message:string};

