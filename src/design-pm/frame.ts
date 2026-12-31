import { agents } from "../agent-studio/training";
import { ranges } from "../agent-studio/mountains";
import { decide } from "../atlas/brief";
import type { Frame, Level } from "./types";

// The reasons double as instructions for the planning model. Pick only methods
// that help resolve this request, even when more capabilities are available.
const library = {
  verify: { name: "来源核验", why: "对照出处、时间与地名，区分原始记录和转述。" },
  survey: { name: "现状盘点", why: "按地点和时间归类，分开列出规划、已建和正在使用的项目。" },
  causes: { name: "问题树", why: "先核实提问中的现象，再区分可能原因、其他解释与缺失证据。" },
  compare: { name: "多准则决策分析", why: "先排除硬性限制，再用相同口径比较候选项。缺测项不计零分。" },
  system: { name: "系统性设计", why: "梳理山体、滨水空间与社区的相互影响，检查改善一处是否把负担转给别处。" },
  interests: { name: "利益相关者地图", why: "对照谁受益、谁承担成本和谁有决定权，不把一方的目标当作共同需求。" },
  discover: { name: "双钻模型 · 发现与定义", why: "先并列几种可能的问题，再按证据和受影响人群筛出值得研究的命题。" },
  diamond: { name: "双钻模型", why: "先比较问题解释，再针对选定的需求发散方案，用边界条件筛出可试的原型。" },
  journey: { name: "用户旅程地图", why: "沿一次出发、到达、使用和离开的过程标出困难，区分有证据的断点和假设。" },
  service: { name: "服务设计 · 服务蓝图", why: "把每个使用环节与背后的信息、场地和服务条件配对，检查哪里可能断开。" },
  future: { name: "未来情景推演", why: "改变一项关键条件，对照不同未来中仍成立的判断，避免把设想当成预测。" },
  test: { name: "反例检验", why: "代入一个相反条件或被遗漏的人群，检验结论何时失效、方案何时应撤回。" },
};

export const methods: Frame["methods"] = Object.values(library);

const status = /现状|已有|现有|有哪些|有什么|都有|盘点|概况|情况|介绍一下|列出|分布|清单|(?:目前|现在|梳理).{0,8}(资料|资源|设施|交通|公交|路线|业态|服务|限制)/;
const fact = /多高|多远|几级|几米|多少|多长|多久|何时|哪年|哪一年|几点|在哪|位于|叫什么|是谁|是什么|是不是|是否|有无|有没有|开了?吗|开放吗|收费吗|免费吗|开门吗|能否|能不能|可以.{0,10}吗|还[有能].{0,8}吗|怎么(去|走|坐|到|预约|报名)|如何(去|走|坐|乘|从|前往|到|预约|报名)|[来起]源|由来|得名/;
const research = /比较|对比|差异|区别|哪[个座]更|优劣|原因|为什么|为何|影响因素|如何形成|选址|适合|适宜|哪里.{0,5}(建|放|设置)|评估|值得|是否应该|要不要|该不该|可行|利弊|风险|发展潜力|未来|机会|痛点|分析|问题|2035/;
const creation = /设计|策划|改善|改进|优化|加强|增强|提升|促进|激活|活化|联动|打造|改造|提出.{0,8}方案|做.{0,8}(产品|方案|项目|活动|服务)|原型|蓝图|构思|规划一|如何让|怎么让|如何实现|更紧密|更多.{0,4}联系|给.{0,8}建议|建议书|写.{0,6}(告示|通知|文案)/;
const people = /居民|村民|老年|老人|行动不便|轮椅|儿童|学生|游客|商户|残障|家庭|亲子|青少年|上班族/;
const service = /服务|接驳|养老|课程|唱歌课|报名|照护|岗位|就业|排班|告示|通知/;
const connection = /联系|连接|联结|打通|联动|关系|山江|江山/;
const journey = /步行|交通|入口|可达|慢行|无障碍|轮椅|步道|接驳|站点|出行|通行|过街|公交|路线|地铁|接送|古道|台阶/;
const choice = /比较|差异|对比|选址|适合|适宜|哪里.{0,6}(放|设置|建)|哪[个座]更|优劣/;
const causes = /为什么|为何|原因|如何形成|影响因素|导致/;

function depth(text: string, focus: string, kind: string): Level {
  // An explicit answer to the PM's question can narrow the initial request.
  if (focus && /只(看|查|需要|要).{0,6}(现状|资源|情况)|先盘点/.test(focus)) return "现状";
  if (/先找值得介入的问题|研究生态水系联系|比较不同群体的收益/.test(focus)) return "研究";
  if (/只(问|查|看|核实|需要|要).{0,6}(事实|数字|时间|高度|海拔)/.test(focus || text)) return "事实";
  if (!text || /先找问题|先找机会|先帮我探索|不确定|不知道|还没想好|找.{0,6}机会|值得.{0,6}介入/.test(text)) return "研究";
  if (/只(看|查|需要|要).{0,6}(现状|资源|情况)|不要.{0,3}(方案|设计)/.test(text) && status.test(text)) return "现状";
  if (causes.test(text) && !/并.{0,8}(设计|方案|建议|改善)/.test(text)) return "研究";
  if (/(设计|改造|规划|建设|工程).{0,9}(现状|进展|建成了吗|何时|目前|有哪些|情况)/.test(text)) return "现状";
  if (/要不要|值不值得|可行吗|是否应该|是否值得|适合|适宜/.test(text) && !/给出.{0,6}方案/.test(text)) return "研究";
  if (/多挣|能否让|能让|增收吗|回本吗|有效吗/.test(text)) return "研究";
  if (!research.test(text) && /售票|审批|通车|开业|建成|开工|运营|停运|开放|报名|启用/.test(text) && fact.test(text) && !/如何让|怎么让|设计一|策划|方案|优化|改善/.test(text)) return "事实";
  if (creation.test(text)) return "设计";
  if (/(现在|目前|当前|眼下|近来)(是个?)?(什么样|是什么样|怎样|如何|怎么样|啥样)[？?。]?$/.test(text)) return "现状";
  if (research.test(text) || kind === "比较" || kind === "原因") return "研究";
  if (/有没有|是否|现有多少|[还可]能.{0,6}吗/.test(text)) return "事实";
  if (status.test(text)) return "现状";
  if (fact.test(text) || /海拔|开放时间|营业时间|票价|人数|面积|台阶数/.test(text)) return "事实";
  return "研究";
}

type Prompt = Pick<Frame, "ask" | "choices">;
function guide(text: string, level: Level, focus: string): Prompt {
  if (focus || level === "事实" || level === "现状" ||
    /不用追问|直接研究|自行判断|不确定|不知道|先探索|还没想好/.test(text)) return { choices: [] };
  if (connection.test(text) && /湘江|江岸|滨江|山江|江山/.test(text) && !people.test(text) && !/生态|历史|文化|步行|公交|水系|慢行/.test(text)) {
    return {
      ask: "你希望山与江的联系，首先改变哪一种体验？",
      choices: ["改善居民日常通行", "让游客读懂渡江历史", "研究生态水系联系", "由 AI 先找机会"],
    };
  }
  if (/音乐节|节庆|文旅活动/.test(text) && /多挣|增收|收入|工资/.test(text)) {
    return {
      ask: "假如活动带来更多消费，优先核对谁真正多拿到了钱？",
      choices: ["本村务工家庭的净收入", "商户新增利润", "村集体收益及分配"],
    };
  }
  if (/音乐节|节庆|文旅活动/.test(text) && !/知名度|品牌|客流|客源|就业|岗位/.test(text)) {
    return {
      ask: "假如活动当天客满，村民收入却没变，算成功吗？",
      choices: ["优先增加村民收入", "优先提升地方辨识度", "比较不同群体的收益"],
    };
  }
  if (choice.test(text) || causes.test(text) || people.test(text)) return { choices: [] };
  if (level === "设计" && !/无障碍|水质|生态|水系|保护|蓝图|原型|路线|方案|文案/.test(text)) {
    return {
      ask: "这次设计优先为谁解决什么困难？",
      choices: ["改善居民日常使用体验", "帮助初访游客找到入口", "降低商户运营成本", "由 AI 先找机会"],
    };
  }
  if ((level === "研究" && !research.test(text)) || /有什么问题|研究什么|从哪入手/.test(text)) {
    return {
      ask: "希望这次研究帮你做出什么判断？",
      choices: ["只看现状和资料缺口", "先找值得介入的问题", "设计一份可测试的方案"],
    };
  }
  return { choices: [] };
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
    if (/多挣|增收|收入|工钱|工资/.test(text)) add("valuation", "分清销售额与实际到手收入");
    if (![...selected.keys()].some(id => !["audit", "gaps", "spatial"].includes(id))) add("resources", "先核对研究对象和可用材料");
  }
  return agents.flatMap(([id, name]) => selected.has(id) ? [{ id, name, reason: selected.get(id)! }] : []);
}

export function frame(question: string, clarification = ""): Frame {
  const source = question.trim();
  const focus = clarification.trim();
  const text = [source, focus].join(" ").normalize("NFKC").replace(/\s+/g, "");
  const places = Object.values(ranges).filter(r => [...text.matchAll(r.names)].length).map(r => r.name);
  const route = decide(text, places);
  const level = depth(text, focus, route.kind);
  const common = {
    level,
    directions: directions(text, level, route),
    ...guide(text, level, focus),
  };
  let goal = focus ? source + "　" + focus : source;
  if (focus && /湘江/.test(text) && connection.test(text) && people.test(text) && level === "设计") {
    const scope = places.length ? places.join("、") : "山体";
    goal = focus === "改善居民日常通行"
      ? "从" + scope + "到湘江，哪些路段影响居民日常通行？怎样改善这些路段？"
      : focus === "让游客读懂渡江历史"
        ? "怎样让游客在" + scope + "读懂渡江登山的历史，同时分清古渡记载和今天的路线？"
        : "如何结合" + scope + "与湘江的空间关系回应这个需求？" + focus;
  }
  if (level === "事实") return {
    ...common, goal, intent: "核实一个具体事实",
    assumption: "同名地点和不同时期的数字可能混在一起。",
    methods: [library.verify],
    stop: "找到直接依据就简答。材料冲突或不足时，说明无法确认并结束。",
  };
  if (level === "现状") return {
    ...common, goal, intent: "整理已有条件及未知项",
    assumption: "有记录不代表今天仍可使用。",
    methods: [library.survey, library.verify],
    stop: "交付带时间和出处的现状与缺口清单，不延伸到方案。",
  };
  if (causes.test(text) && level === "研究") return {
    ...common, goal: "先检验现象是否成立，再比较可能解释。" + goal,
    intent: "检验现象与可能原因",
    assumption: "提问中的现象、成因和因果关系都需要分别核对。",
    methods: [library.causes, library.test],
    stop: "列出有依据的解释、反例与未决因素，无法归因时保持开放。",
  };
  if (level === "研究" && (choice.test(text) || route.kind === "比较")) return {
    ...common, goal: "在相同时间范围和评价口径下比较。" + goal,
    intent: "比较差异与选择条件",
    assumption: "不同地点、方案或群体的资料可能无法直接比较。",
    methods: [library.compare, library.test],
    stop: "说明可比较项、排除条件和判断边界，证据不足不强行排名。",
  };
  const design = level === "设计";
  const complex = connection.test(text) || /生态|系统|水系|保护/.test(text);
  const selected = [complex ? library.system : design ? library.diamond : library.discover];
  if (/多挣|增收|净收入|家庭收入/.test(text) && !design) return {
    ...common, goal: "追踪新增消费到实际收益的路径，扣除原有收入与新增成本。" + goal,
    intent: "检验增收假设",
    assumption: "消费总额上升时，务工家庭可能仍无新增收入。",
    methods: [library.interests, library.test],
    stop: "给出可复算的增量收支口径，说明哪些条件会推翻增收判断。",
  };
  if (journey.test(text)) selected.push(library.journey);
  else if (people.test(text) || /收入|利益|音乐节/.test(text)) selected.push(library.interests);
  if (design && service.test(text)) selected.push(library.service);
  if (/2035|未来|情景/.test(text)) selected.push(library.future);
  if (design) selected.push(library.test);
  return {
    ...common, goal,
    intent: design ? "比较思路并做出可检验的样稿" : "界定问题和设计机会",
    assumption: "提问中的构想可能只满足部分人的诉求，需比较替代解释。",
    methods: selected,
    stop: design ? "形成可直接阅读的设计小样，说明失效条件和未核实项。" : "说明谁受影响、哪些证据支持判断、哪些解释仍未排除。",
  };
}
