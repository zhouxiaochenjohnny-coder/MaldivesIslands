/* 全局类型：供 `tsc --checkJs` 检查 js/ 下的普通脚本，不参与运行。 */

type Transfer = "speedboat" | "seaplane" | "domestic";
type Meal = "BB" | "HB" | "FB" | "AI";

/** data.js 里的一座岛（scripts/build_data.py 生成） */
interface IslandRaw {
  id: number; zh: string; en: string; alias: string;
  star: 4 | 5 | 6 | 7;
  transfer: Transfer[]; minutes: number | null; transferText: string;
  meals: Meal[];
  reef: 1 | 2 | 3 | 4 | 5;
  beach: "A" | "B" | "C";
  tags: string[];
  poolSand: boolean; poolWater: boolean; kidsPlay: boolean;
  atoll: string; atollEn: string;
  size: "小型" | "中型" | "大型" | ""; sizeRaw: string;
  group: string;
  renovated: number | null; rooms: number | null;
  beachVillas: number | null; waterVillas: number | null;
  restaurants: number | null; bars: number | null;
  chinese: boolean; trailing: boolean; glass: boolean;
  price: number | null; priceNote: string;
  pros: string[]; cons: string[];
}

/** MI.derive 之后的岛：多了推导字段 */
interface Island extends IslandRaw {
  beachScore: number; adults: boolean; ageLimit: boolean; honeymoon: boolean;
  aiOnly: boolean; nightOk: boolean; unique: string[]; search: string;
}

/** 问卷答案 */
interface Answers {
  group: "couple" | "family" | "friends" | "diver" | null;
  budget: number | null;
  prefs: string[];
  arrival: "day" | "night" | "unknown" | null;
  seasick: "no" | "mild" | "yes" | null;
}

/** 推荐结果 */
interface Match { isl: Island; score: number; good: string[]; warn: string[]; }

interface MINamespace {
  derive(list: IslandRaw[]): Island[];
  score(isl: Island, a: Answers, thisYear?: number): Match | null;
  recommend(list: Island[], a: Answers, thisYear?: number): Match[];
  esc(s: unknown): string;
  [key: string]: any;
}

interface Window {
  MI: MINamespace;
  ISLANDS: IslandRaw[];
  DATA_UPDATED: string;
  DATA_SOURCE: string;
}
declare var MI: MINamespace;
declare var ISLANDS: IslandRaw[];
