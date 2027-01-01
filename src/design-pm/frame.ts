import { agents } from "../agent-studio/training";
import { decide } from "../atlas/brief";
import type { Frame, Level } from "./types";
import { library, type Method } from "./methods";

export { methods } from "./methods";

// Raw questions and corrections stay in Context. Route only on the requested
// clause, so "不是要方案，只看现状" never schedules a designer.
function requested(value: string) {
  return value.normalize("NFKC").replace(/\s+/g, "")
    .replace(/(?:(?<!是)不是|(?<!要)不要|不看|不需要|不想|不问|不做|不用|不必|无需|先不|不考虑|不关注|而非|别做|别看)[^,。!?、;]*?(?=而是|只[要查问看需]|我想|请|[,。!?、;]|$)/g, "")
    .replace(/^[,。!?、;]*(?:而是|我是想|我想要的是|是指|是想)?/, "");
}

const status = /现状|现况|近况|已有|现有|有哪些|有什么|都有|盘点|概况|情况|介绍一下|列出|分布|清单|(?:目前|现在|梳理).{0,8}(资料|资源|设施|交通|公交|路线|业态|服务|限制)/;
const fact = /多高|多远|几级|几米|多少|多长|多久|何时|哪年|哪一年|几点|在哪|位于|叫什么|是谁|是什么|是不是|是否|有无|有没有|开了?吗|开放吗|收费吗|免费吗|开门吗|能否|能不能|可以.{0,10}吗|还[有能].{0,8}吗|怎么(去|走|坐|到|预约|报名)|如何(去|走|坐|乘|从|前往|到|预约|报名)|[来起]源|由来|得名/;
const research = /比较|对比|差异|区别|哪[个座]更|优劣|原因|为什么|为何|影响因素|如何形成|选址|适合|适宜|哪里.{0,5}(建|放|设置)|评估|值得|是否应该|要不要|该不该|可行|利弊|风险|发展潜力|未来|机会|痛点|分析|问题|2035/;
const creation = /设计|策划|改善|改进|优化|加强|增强|提升|促进|激活|活化|联动|打造|改造|(?:如何|怎样|怎么)(?:才能|重新|再次)?(?:建立|重建|连接|打通|串联|构建|恢复)|做.{0,8}(产品|方案|项目|活动|服务)|原型|蓝图|构思|规划一|方案|画布|故事板|工作坊|共创|双钻|怎么做|怎么让|如何让|如何实现|更紧密|更多.{0,4}联系|给.{0,8}建议|建议书|写.{0,6}(告示|通知|文案)/;
const people = /居民|村民|村户|市民|住户|老年|老人|长者|视障|听障|残疾|盲人|父母|家长|带娃|大学生|志愿者|摊主|新手|访客|行动不便|轮椅|儿童|学生|游客|商户|残障|家庭|亲子|青少年|上班族/;
const service = /服务|接驳|养老|课程|唱歌课|报名|照护|岗位|就业|排班|告示|通知/;
const connection = /联系|连接|联结|打通|联动|关系|衔接|联通|串联|山江|江山/;
const journey = /步行|交通|入口|可达|慢行|无障碍|轮椅|步道|接驳|站点|出行|通行|过街|公交|路线|地铁|接送|古道|台阶/;
const choice = /比较|差异|对比|选址|适合|适宜|哪里.{0,6}(放|设置|建)|哪[个座]更|优劣/;
const causes = /为什么|为何|原因|如何形成|影响因素|导致/;

const festival = /音乐节|节庆|文旅活动/;
const income = /多挣|多赚|增收|净收入|家庭收入|到手收入|村民.{0,6}收入/;
const mobility = /无障碍|步行不便|轮椅|残障|视障|听障|盲人|行动不便|残疾|包容性/;
const statusOnly = /^(?:现状|概况|已有资源)[。!?]?$|(?:只|仅|先)(?:问|查|看|需要|要|了解|想知道|盘点|列出|说).{0,10}(现状|现况|已有|资源|情况|清单|现在怎么样)|先盘点/;
const factOnly = /(?:只|仅)(?:问|查|看|核实|需要|要|想知道).{0,6}(事实|数字|时间|高度|海拔|几点|票价)/;
const explore = /先找问题|先找机会|先帮我探索|不确定|不知道|还没想好|找.{0,6}机会|值得.{0,6}介入/;

function depth(text: string, focus: string, kind: string): Level {
  // A direct answer overrides the original invitation to design.
  if (factOnly.test(focus || text)) return "事实";
  if (statusOnly.test(focus || text) || (focus && /现状|现况/.test(focus) && !creation.test(focus))) return "现状";
  if (/先找值得介入的问题|研究生态水系联系|比较不同群体的收益|只(?:看|分析|研究).{0,8}(原因|影响|问题|可行性)/.test(focus)) return "研究";
  if (!text || explore.test(text)) return "研究";
  if (/(检查|评估|核对|分析|有哪些).{0,18}(风险|隐患|可行性|社会影响|社会效益)|(?:能否|是否|能|会).{0,10}(社会效益|社会价值|社会影响|带来.{0,5}改变)/.test(text)) return "研究";
  if (/(设计|改造|规划|建设|工程|方案).{0,9}(现状|进展|建成了吗|何时|目前|有哪些|情况)|已有.{0,8}方案|有哪些.{0,8}方案/.test(text)) return "现状";
  if (/要不要|值不值得|可行吗|是否应该|是否值得|该不该/.test(text) && !/(给出|提出|提供|并设计).{0,6}方案/.test(text)) return "研究";
  if (causes.test(text) && !/(并|再|然后|同时).{0,8}(设计|方案|建议|改善)/.test(text)) return "研究";
  if (/(设计|策划|制作|写|做|画).{0,8}(适合|一[个套份条张]|样稿|方案|蓝图|原型|通知|文案|画布)/.test(text)) return "设计";
  if (/适合|适宜|能否让|能让|增收吗|回本吗|有效吗/.test(text) || (income.test(text) && !creation.test(text) && !/多少|哪年|何时/.test(text))) return "研究";
  if (!research.test(text) && /售票|审批|通车|开业|建成|开工|运营|停运|开放|报名|启用/.test(text) && fact.test(text) && !/如何让|怎么让|设计一|策划|方案|优化|改善/.test(text)) return "事实";
  if (creation.test(text)) return "设计";
  if (/(现在|目前|当前|眼下|近来)(是个?)?(什么样|是什么样|怎样|如何|怎么样|啥样)[?。]?$/.test(text)) return "现状";
  if (research.test(text) || kind === "比较" || kind === "原因") return "研究";
  if (/有没有|是否|现有多少|[还可]能.{0,6}吗/.test(text)) return "事实";
  if (status.test(text)) return "现状";
  if (fact.test(text) || /海拔|开放时间|营业时间|票价|人数|面积|台阶数/.test(text)) return "事实";
  return "研究";
}

type Prompt = Pick<Frame, "ask" | "choices">;
function guide(text: string, level: Level, answered: boolean): Prompt {
  const done = { choices: [] };
  if (!text || answered || level === "事实" || level === "现状" ||
    /直接研究|自行判断|不确定|不知道|先探索|还没想好|综合判断/.test(text)) return done;

  // A broad “take a look” request benefits from one scope confirmation.
  if (/帮我看看|帮我了解一下|先看看/.test(text) && sites(text).length) {
    const place = sites(text)[0];
    return { ask: `这次先盘点${place}的现状吗？`, choices: [`只看${place}的现状和资料缺口。`] };
  }

  // Ask one high-level confirmation only when the brief is genuinely open.
  // The user can answer freely when none of the broad directions fits.
  if (connection.test(text) && /湘江|江岸|滨江|山江|江山/.test(text) &&
      !choice.test(text) && !people.test(text) && !journey.test(text) &&
      !/文化|历史|生态|水系|视线|导览/.test(text)) {
    return {
      ask: "这次山与江的研究，重点是居民出行与空间联系吗？",
      choices: ["按居民出行、空间联系、文化理解和生态水系综合判断。"],
    };
  }
  if (festival.test(text) && income.test(text) &&
      !/净收入|到手|扣除|成本|利润|工资|务工|商户|村集体|可支配/.test(text)) {
    return {
      ask: "这次要把居民扣除新增成本后的实际净收入作为增收标准吗？",
      choices: ["核对居民扣除新增成本后的实际净收入变化。"],
    };
  }
  if (festival.test(text) && !creation.test(text) && !income.test(text) &&
      !/知名度|品牌|客流|客源|就业|岗位|收入|增收|成本|生态|承载|空间/.test(text)) {
    return {
      ask: "这次活动研究，重点放在居民收益上吗？",
      choices: ["综合比较居民收益、生态承载和空间运营条件。"],
    };
  }
  if (level === "设计" && !choice.test(text) && !people.test(text) &&
      !/指引|告示|通知|台阶|入口|接驳|试点|停车|设施|景观|排班|服务|产品|画布|工作坊|脚本|故事板|分镜|界面|样稿|双钻|设计思维|原型|方案/.test(text)) {
    return {
      ask: "这个设计任务最先要改善的是附近人的日常使用体验吗？",
      choices: ["由 AI 综合判断最需要优先解决的设计问题。"],
    };
  }
  if (level === "研究" && !research.test(text) && !choice.test(text) &&
      !creation.test(text) && !income.test(text) &&
      !/研究|影响|成效|客流|访谈|资产|反馈|治理|论证|检验|证据|原因|问题/.test(text)) {
    return {
      ask: "这次先从现状和资料缺口开始研究吗？",
      choices: ["由 AI 从资料中判断最值得深入的研究方向。"],
    };
  }
  return done;
}

// Reuse the existing nine direction IDs. Specialize lookups that the generic
// router treats broadly, e.g. “在哪里” is not necessarily a siting request.
function directions(text: string, level: Level, routed: ReturnType<typeof decide>): Frame["directions"] {
  const selected = new Map<string, string>();
  const add = (id: string, reason: string) => selected.set(id, reason);
  if (level === "事实" || level === "现状") {
    if (journey.test(text) || /如何去|怎么(去|走|坐|到)|停车|索道/.test(text)) add("connectivity", "核对交通和路径条件");
    if (/保护|政策|法规|用地|限制|审批|红线|约束|允许|条例/.test(text)) add("constraints", "核对限制和适用条款");
    if (/经营|商业|业态|餐饮|门店|民宿|商户|补给|票价/.test(text)) add("business", "核对在营服务和价格口径");
    if (/口碑|评价|使用体验|客流|反馈|投诉|人流|养老|唱歌课|社区服务/.test(text)) add("feedback", "按来源和时段辨别公开反馈");
    if (/收入|营收|总价|估值|成本|投资|产值/.test(text)) add("valuation", "核对金额的口径和范围");
    if (/文化|历史|资源|古迹|开放|设施|海拔|高度|生态|面积|由来|得名/.test(text) || !selected.size)
      add("resources", "核对地点、资源及其状态");
    if (level === "现状" && /分布|地图|坐标/.test(text)) add("spatial", "核对已标注的位置");
  } else {
    for (const [id, reason] of routed.picks)
      if (reason !== "问题未指向特定维度，全面检索") add(id, reason);
    if (people.test(text) || service.test(text)) add("feedback", "区分受益人的需求和运营方的设想");
    if (connection.test(text) || journey.test(text)) add("connectivity", "识别空间关系与通行断点");
    if (/历史|生态|故事|记忆|文化|音乐节|景观/.test(text)) add("resources", "核对可利用资源与历史叙事的边界");
    if (/生态|建设|工程|新建/.test(text)) add("constraints", "排查保护范围与干预限制");
    if (/活动|音乐节|就业|收入|订单|岗位|增收/.test(text)) add("business", "区分现有业态和假设中的运营模式");
    if (/多挣|多赚|增收|收入|工钱|工资|利润/.test(text)) add("valuation", "分清销售额与实际到手收入");
    if (![...selected.keys()].some(id => !["audit", "gaps", "spatial"].includes(id))) add("resources", "先核对研究对象和可用材料");
  }
  return agents.flatMap(([id, name]) => selected.has(id) ? [{ id, name, reason: selected.get(id)! }] : []);
}

type MethodKey = keyof typeof library;
function shortlist(...items: Method[]): Frame["methods"] {
  return [...new Set(items)].slice(0, 3).map(({ name, why }) => ({ name, why }));
}

// Pick methods by the decision and the evidence available. Prefer a concrete
// task (e.g. a shared-space agreement) to a general process like Double Diamond.
const studyTools: [RegExp, MethodKey][] = [
  [/共管|公共池塘|公地|共同维护|共享.{0,6}(空间|资源)|资源治理/, "commons"],
  [/社区资产|社区.{0,6}(资源|技能|互助|组织)|ABCD/i, "assets"],
  [/社区共创|协同设计|参与式|共创|工作坊/, "codesign"],
  [/社会创新|试点.{0,8}(扩|推广|持续)|推广.{0,6}试点|规模化/, "spiral"],
  [/社会影响|社会价值|长期成效|社会效益|变革理论|受益程度/, "change"],
  [/反馈回路|恶性循环|良性循环|相互强化|因果回路/, "loops"],
  [/访谈|问卷|投诉|评论|留言|主题分析/, "themes"],
  [/停留|驻足|行为观察|公共生活|分时观察/, "observation"],
  [/参与率|参与意愿|行为改变|不愿|行为障碍|COM-B/i, "behaviour"],
  [/同理心|用户画像|心理|真实感受/, "empathy"],
  [/使用流程|报名流程|首次使用|认知走查|可用性/, "walkthrough"],
  [/利益|受益|权责|冲突|利益相关者/, "interests"],
  [/损失|风险|失败|隐患/, "premortem"],
];

function recommend(text: string, design: boolean): Frame["methods"] {
  const chosen: Method[] = [];
  const add = (key: MethodKey) => chosen.push(library[key]);
  const tool = studyTools.find(([pattern]) => pattern.test(text))?.[1];
  if (tool) add(tool);
  if (connection.test(text) || /生态|系统|水系|保护/.test(text)) add("system");
  if (journey.test(text)) add("journey");
  if (/逆推|倒推|路线图|分阶段|里程碑/.test(text)) add("backcast");
  else if (/2035|未来|情景/.test(text)) add("future");
  if (design) {
    if (mobility.test(text)) add("inclusive");
    if (/运营模式|商业模式|营收模式|收支平衡|持续运营|盈利模式/.test(text)) add("model");
    else if (/故事板|脚本|叙事|导览解说|分镜/.test(text)) add("storyboard");
    else if (/原型|样稿|告示|界面|通知|文案/.test(text)) add("prototype");
    else if (service.test(text)) add("service");
    if (!chosen.length || /双钻|设计思维/.test(text))
      add(/双钻/.test(text) || (!people.test(text) && !/设计思维/.test(text)) ? "diamond" : "thinking");
  }
  if (!design && !chosen.length) add("discover");
  if (chosen.length === 1 && (people.test(text) || /收入|音乐节/.test(text)))
    add("interests");
  if (design) add("test");
  return shortlist(...chosen);
}

export const XIANGJIANG_MOUNTAINS = [
  "书堂山", "麻潭山", "鹅羊山", "秀峰山", "谷山", "岳麓山",
  "凤凰山", "天马山", "狮峰山", "大王山", "昭山",
] as const;

function sites(text: string) {
  const names = XIANGJIANG_MOUNTAINS.filter(name =>
    text.includes(name) || (name === "岳麓山" && /岳鹿山|嶽麓山|麓山景区/.test(text)) ||
    (name === "鹅羊山" && /鵝羊山|鹅杨山/.test(text)),
  ).map(String);
  if (/黑[麋糜][峰峯]/.test(text)) names.push("黑麋峰");
  return [...new Set(names)];
}

export function frame(question: string, clarification = ""): Frame {
  const source = question.trim();
  const reply = clarification.trim();
  const original = requested(source);
  const focus = requested(reply);
  // Corrections can replace the target or task. Retain subject anchors when
  // the replacement omits the original location (e.g. "不是增收，是生态影响").
  const correction = !!focus && /^(?:我)?(?:不是|不想|不问|不看|不需要|不要|不对|改成|改为)/.test(reply);
  const anchors = [
    ...(sites(focus).length ? [] : sites(original)),
    ...(original.match(/湘江|音乐节|养老服务站|古渡/g) ?? []),
  ];
  const text = (correction ? anchors.join("") : original) + " " + focus;
  const places = sites(text);
  // "重新建立联系" contains "新建" across a word boundary. The atlas
  // siting rule should only run when the user actually proposes construction.
  const lookupText = text.replaceAll("重新建立", "建立");
  const route = decide(lookupText, places);
  const level = depth(text.trim(), focus, route.kind);
  const common = {
    level,
    directions: directions(lookupText, level, route),
    ...guide(text.trim(), level, !!reply || /不用追问|不要追问|不必追问|无需追问/.test(source)),
  };
  let goal = reply ? source + "　" + reply : source;
  if (correction) {
    goal = (anchors.length ? anchors.join("、") + "，" : "") + focus.replace(/^是(?!否|不是)/, "");
  } else if (focus && /湘江/.test(text) && connection.test(text) && people.test(text) && level === "设计") {
    const scope = places.length ? places.join("、") : "山体";
    goal = focus === "改善居民日常通行"
      ? "从" + scope + "到湘江，哪些路段影响居民日常通行？怎样改善这些路段？"
      : focus === "让游客读懂渡江历史"
        ? "怎样让游客在" + scope + "读懂渡江登山的历史，同时分清古渡记载和今天的路线？"
        : "如何结合" + scope + "与湘江的空间关系回应这个需求？" + reply;
  }
  if (level === "事实") return {
    ...common, goal, intent: "核实一个具体事实",
    assumption: "同名地点和不同时期的数字可能混在一起。",
    methods: shortlist(library.verify),
    stop: "找到直接依据就简答。材料冲突或不足时，说明无法确认并结束。",
  };
  if (level === "现状") return {
    ...common, goal, intent: "整理已有条件及未知项",
    assumption: "有记录不代表今天仍可使用。",
    methods: shortlist(library.survey, library.verify),
    stop: "交付带时间和出处的现状与缺口清单，不延伸到方案。",
  };
  if (causes.test(text) && level === "研究") {
    const tool = studyTools.find(([pattern]) => pattern.test(text))?.[1];
    return {
      ...common, goal: "先检验现象是否成立，再比较可能解释。" + goal,
      intent: "检验现象与可能原因",
      assumption: "提问中的现象、成因和因果关系都需要分别核对。",
      methods: shortlist(library.causes, ...(tool ? [library[tool]] : []), library.test),
      stop: "列出有依据的解释、反例与未决因素，无法归因时保持开放。",
    };
  }
  if (level === "研究" && (choice.test(text) || route.kind === "比较")) return {
    ...common, goal: "在相同时间范围和评价口径下比较。" + goal,
    intent: "比较差异与选择条件",
    assumption: "不同地点、方案或群体的资料可能无法直接比较。",
    methods: shortlist(library.compare, library.test),
    stop: "说明可比较项、排除条件和判断边界，证据不足不强行排名。",
  };
  const design = level === "设计";
  if (income.test(text) && !design) return {
    ...common, goal: "追踪新增消费到实际收益的路径，扣除原有收入与新增成本。" + goal,
    intent: "检验增收假设",
    assumption: "消费总额上升时，务工家庭可能仍无新增收入。",
    methods: shortlist(library.interests, library.change, library.test),
    stop: "给出可复算的增量收支口径，说明哪些条件会推翻增收判断。",
  };
  return {
    ...common, goal,
    intent: design ? "比较思路并做出可检验的样稿" : "界定问题和设计机会",
    assumption: "提问中的构想可能只满足部分人的诉求，需比较替代解释。",
    methods: recommend(text, design),
    stop: design ? "形成可直接阅读的设计小样，说明失效条件和未核实项。" : "说明谁受影响、哪些证据支持判断、哪些解释仍未排除。",
  };
}
