export function toggleHill(ids: string[], id: string) {
  if (ids.includes(id)) return ids.filter((key) => key !== id);
  return [...ids, id];
}

/** Place aliases used in natural-language questions. The map may still have a
 * stale selection when a new question is submitted, so these aliases are
 * resolved before the selected-place list is sent to the PM API. */
export const HILL_ALIASES: Record<string, string[]> = {
  yuelu: ["湖南大学", "湖大", "岳麓书院", "爱晚亭", "东方红广场", "朱张渡"],
  dawang: ["湘江欢乐城", "巴溪洲", "电影小镇", "曾国藩墓", "桐溪"],
  shutang: ["铜官窑", "欧阳询"],
};

export function namedHills(text: string, hills: Record<string, { name: string }>) {
  return Object.keys(hills)
    .filter((k) => k !== "all")
    .map((key) => {
      const terms = [hills[key].name, ...(HILL_ALIASES[key] || [])];
      const positions = terms.map((term) => text.indexOf(term)).filter((position) => position >= 0);
      return { key, position: positions.length ? Math.min(...positions) : -1 };
    })
    .filter((item) => item.position >= 0)
    .sort((a, b) => a.position - b.position)
    .map((item) => item.key);
}
