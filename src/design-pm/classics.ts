import type { Evidence } from "./types";

/**
 * Curated local references for the eleven hills in the Xiangjiang 2035 atlas.
 * These are intentionally short, auditable leads. They provide a stable
 * offline baseline when the team index or a web search is unavailable.
 */
export type ClassicRecord = Omit<Evidence, "id" | "direction"> & {
  hills: string[];
  keywords: string[];
};

export const XIANGJIANG_HILLS = [
  "书堂山", "麻潭山", "鹅羊山", "秀峰山", "谷山", "岳麓山",
  "凤凰山", "天马山", "狮峰山", "大王山", "昭山",
] as const;

const wiki = (slug: string) => `https://zh.wikipedia.org/wiki/${encodeURIComponent(slug)}`;
const wikiSearch = (term: string) => `https://zh.wikipedia.org/w/index.php?search=${encodeURIComponent(term)}`;

export const classics: ClassicRecord[] = [
  { hills: ["岳麓山"], keywords: ["岳麓", "书院", "爱晚亭", "文脉", "历史"], title: "岳麓山与岳麓书院历史线索", url: wiki("岳麓山"), excerpt: "岳麓山与岳麓书院、爱晚亭共同构成长沙西岸重要的山水文化空间。涉及书院沿革、名胜题刻和游览开放状态时，应分别核对古代文献、文保名录与今天的管理公告。", sourceType: "本地史料/知识库" },
  { hills: ["岳麓山"], keywords: ["杜甫", "道林", "玉泉", "盘纡", "诗", "原典"], title: "杜甫《岳麓山道林二寺行》原句", url: wikiSearch("岳麓山道林二寺行"), excerpt: "杜甫《岳麓山道林二寺行》写道：‘玉泉之南麓山殊，道林林壑争盘纡。’这是可直接核对的唐代山寺空间描写，可用于说明岳麓山的泉、麓、林壑与寺院关系，古诗意象不能替代今日边界和步行实测。", sourceType: "本地史料/知识库" },
  { hills: ["岳麓山"], keywords: ["张栻", "岳麓书院记", "成就人才", "传道", "济斯民", "教育"], title: "张栻《岳麓书院记》原句", url: wikiSearch("张栻 岳麓书院记"), excerpt: "张栻《岳麓书院记》有句：‘盖欲成就人才，以传道而济斯民也。’这句话把书院的育人与公共责任说得很清楚，可作为当代公共学习、开放课程与山体文化导览的历史依据，具体转译仍需结合校园开放和景区管理条件。", sourceType: "本地史料/知识库" },
  { hills: ["岳麓山"], keywords: ["爱晚亭", "杜牧", "停车坐爱枫林晚", "霜叶红于二月花", "罗典", "红叶亭"], title: "爱晚亭命名与杜牧《山行》原句", url: wikiSearch("爱晚亭"), excerpt: "爱晚亭名称通常追溯至杜牧《山行》‘停车坐爱枫林晚，霜叶红于二月花’的名句，罗典将红叶亭改名为爱晚亭的沿革见于岳麓山地方叙述。引用时应把诗句与亭名沿革分开标注，并核对地方志或石刻原文。", sourceType: "本地史料/知识库" },
  { hills: ["岳麓山"], keywords: ["陶澍", "印心石屋", "朱张渡", "水陆洲", "摩崖", "渡江"], title: "陶澍《印心石屋石刻》路线线索", url: "https://zh.wikipedia.org/wiki/陶澍", excerpt: "清代陶澍《印心石屋石刻》留下从朱张渡一带渡江、经水陆洲入城并登临岳麓山的路线记忆。它适合用作山江文化联系的史料线索，今天的步行路径和渡口状态仍需以现场与现行交通资料核验。", sourceType: "本地史料/知识库" },
  { hills: ["天马山", "谷山"], keywords: ["汉代", "长沙王", "王陵", "墓群", "文保", "考古"], title: "天马山与谷山汉代长沙王陵墓群线索", url: wikiSearch("长沙王陵墓群"), excerpt: "天马山、谷山一带有汉代长沙王陵墓群的考古与文保线索。讨论开发、导览或活动时，应先核对保护范围、建设控制地带和考古调查结论，不能把传说或地名直接当作已确认的墓葬点位。", sourceType: "本地史料/知识库" },
  { hills: ["天马山", "谷山"], keywords: ["史记", "长沙定王", "刘发", "长沙国", "原典", "沿革"], title: "《史记·五宗世家》长沙定王原句", url: wikiSearch("史记 五宗世家 长沙定王"), excerpt: "《史记·五宗世家》记载：‘长沙定王发，母唐姬，故程姬侍者。’这条原典可用于校准西汉长沙国的历史时间层，但不能据此直接判断天马山、谷山某一处墓葬的具体位置，位置和保护范围应以考古与文保档案为准。", sourceType: "本地史料/知识库" },
  { hills: ["大王山"], keywords: ["曾国藩", "墓", "桐溪寺", "巴溪洲", "沿革", "历史"], title: "大王山历史记忆与曾国藩墓线索", url: wiki("曾国藩墓"), excerpt: "大王山片区可从曾国藩墓、桐溪寺及巴溪洲沿岸历史记忆切入，区分可核验的文保或地名资料与地方叙事。具体开放、管理和活动承载条件应以主管部门公告及现场踏勘为准。", sourceType: "本地史料/知识库" },
  { hills: ["书堂山"], keywords: ["欧阳询", "书堂", "读书台", "铜官窑", "传说", "书法"], title: "书堂山与欧阳询读书台史迹", url: wiki("书堂山"), excerpt: "书堂山的欧阳询读书台等内容常见于地方史迹和传说叙述。正文应明确区分有文献或遗址依据的史迹与地方相传，并可将书堂山与铜官窑的工艺、书法和滨江文化联系起来。", sourceType: "本地史料/知识库" },
  { hills: ["书堂山"], keywords: ["铜官窑", "题诗", "君生我未生", "长沙窑", "唐代", "原典"], title: "长沙窑出土题诗与书堂山—铜官窑文脉", url: wikiSearch("长沙窑 题诗 君生我未生"), excerpt: "长沙窑出土瓷器中可见题诗，常见释读如‘君生我未生，我生君已老’。引用这类材料时应以博物馆或考古出版物的释读为准，并把出土器物证据与书堂山欧阳询地方传说分开，不能把题诗作者或年代写死。", sourceType: "本地史料/知识库" },
  { hills: ["昭山"], keywords: ["昭山", "山市晴岚", "潇湘八景", "古渡", "湘江", "古典"], title: "昭山与潇湘八景‘山市晴岚’", url: wiki("昭山"), excerpt: "昭山与‘山市晴岚’这一潇湘山水题咏传统相关，湘江古渡和沿岸视线是研究山江关系的历史入口。景观意象不能直接替代今天的通行、岸线和游览数据，应做古今对照。", sourceType: "本地史料/知识库" },
  { hills: ["昭山"], keywords: ["潇湘八景", "山市晴岚", "宋迪", "题咏", "山水画", "原典"], title: "宋迪《潇湘八景图》‘山市晴岚’题名", url: wikiSearch("潇湘八景 山市晴岚"), excerpt: "‘山市晴岚’是宋迪《潇湘八景图》传统中的题名，后世题咏沿用这一景观意象。它可以转译为观察山体、江面、城镇和天气关系的公共观景机制，但不能把画题当作昭山今日仍具同样视线的实测证明。", sourceType: "本地史料/知识库" },
  { hills: ["鹅羊山"], keywords: ["鹅羊", "道教", "洞天", "古迹", "民间", "传说"], title: "鹅羊山道教洞天与古迹线索", url: wiki("鹅羊山"), excerpt: "鹅羊山的道教洞天、古迹和地方传说可作为文化资源线索。用于策划时要分开记载、传说和现状开放条件，先核对碑刻、地方志、文保名录与现场点位。", sourceType: "本地史料/知识库" },
  { hills: ["鹅羊山"], keywords: ["云笈七签", "七十二福地", "第二十", "鹅羊山福地", "道教", "原典"], title: "《云笈七签》鹅羊山福地条目", url: wikiSearch("云笈七签 七十二福地 鹅羊山"), excerpt: "道教典籍《云笈七签》所列七十二福地中有‘第二十鹅羊山福地’的条目。这里应作为典籍中的道教地理称谓引用，不能把典籍称谓直接等同于今天的游线、设施或开放状态，后续应核对原书版本和地方碑刻。", sourceType: "本地史料/知识库" },
  { hills: ["凤凰山"], keywords: ["凤凰山", "沿革", "山体", "社区", "文保", "湘江"], title: "凤凰山沿革与沿江空间线索", url: wikiSearch("凤凰山 长沙"), excerpt: "凤凰山需要结合地方志、行政区划沿革和现行空间规划核对山体边界及沿江联系。公开网页中的同名山体较多，使用资料时必须先确认长沙湘江沿岸的对象。", sourceType: "本地史料/知识库" },
  { hills: ["秀峰山"], keywords: ["秀峰山", "沿革", "社区", "设施", "空间", "长沙"], title: "秀峰山地方沿革与社区资源线索", url: wikiSearch("秀峰山 长沙"), excerpt: "秀峰山的历史和社区设施资料分散，适合先以地方志、街道公告和现场走访建立点位清单，再讨论服务或活动设计。不要把同名景点的资料混入本项目。", sourceType: "本地史料/知识库" },
  { hills: ["麻潭山"], keywords: ["麻潭山", "沿革", "山体", "乡土", "湘江", "地方志"], title: "麻潭山地方志检索线索", url: "https://www.changsha.gov.cn/", excerpt: "麻潭山的公开史料相对稀疏，可从长沙地方志、区县志、村志和自然资源规划资料检索山名异写、行政沿革及沿江交通。当前缺少具体原文时，应把它作为定向补采任务。", sourceType: "本地史料/知识库" },
  { hills: ["狮峰山"], keywords: ["狮峰山", "沿革", "山体", "规划", "湘江", "文保"], title: "狮峰山沿江规划核查线索", url: "https://www.changsha.gov.cn/", excerpt: "狮峰山应优先核对正式山名、所属行政区和规划图则，再连接历史、生态与公共服务资料。由于同名地点可能较多，任何点位和路线判断都应记录来源与核验日期。", sourceType: "本地史料/知识库" },
  { hills: ["麻潭山", "鹅羊山", "秀峰山", "凤凰山", "狮峰山"], keywords: ["十一座山", "湘江", "沿岸", "山体", "规划", "比较"], title: "湘江沿岸十一座山的比较底表", url: "https://www.changsha.gov.cn/", excerpt: "本项目沿江十一座山为书堂山、麻潭山、鹅羊山、秀峰山、谷山、岳麓山、凤凰山、天马山、狮峰山、大王山和昭山。横向比较前应统一山名、范围、证据日期与评价口径，黑麋峰属于可扩展检索对象。", sourceType: "本地史料/知识库" },
  { hills: ["黑麋峰"], keywords: ["黑麋峰", "黑糜峰", "森林公园", "扩展", "生态"], title: "黑麋峰扩展资料线索", url: wikiSearch("黑麋峰 国家森林公园"), excerpt: "黑麋峰不是湘江沿岸十一座山的正式名单成员，但可作为扩展对照对象。森林公园、生态保护和活动承载资料必须与沿江山体分开标记。", sourceType: "本地史料/知识库" },
];

function terms(value: string) {
  return value.normalize("NFKC").toLowerCase().match(/[\u4e00-\u9fff]{2}|[a-z0-9]+/g) ?? [];
}

export function searchClassics(question: string, places: string[] = [], limit = 12): ClassicRecord[] {
  const query = new Set(terms(question));
  const target = new Set(places);
  return classics
    .map((item, index) => {
      const hillScore = item.hills.some((hill) => target.has(hill)) ? 8 : 0;
      const score = hillScore + item.keywords.reduce((n, word) => n + (query.has(word) || question.includes(word) ? 2 : 0), 0) + (query.has("历史") && item.sourceType === "本地史料/知识库" ? 1 : 0);
      return { item, score, index };
    })
    .filter(({ score, item }) => score > 0 || (!target.size && item.hills.length > 1 && query.has("山")))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, limit)
    .map(({ item }) => item);
}

export function classicEvidence(question: string, places: string[] = [], limit = 12): Evidence[] {
  return searchClassics(question, places, limit).map((item, index) => ({
    id: `L${index + 1}`,
    title: item.title,
    url: item.url,
    excerpt: item.excerpt,
    direction: "本地史料/知识库",
    sourceType: item.sourceType,
  }));
}
