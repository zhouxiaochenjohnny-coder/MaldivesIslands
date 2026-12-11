// 运行：node tests/scoring.test.js
const assert = require("assert");
global.window = global;
require("../js/data.js");
require("../js/config.js");
const MI = require("../js/scoring.js");
const islands = MI.derive(window.ISLANDS);
const base = { group: "couple", budget: 0, prefs: ["reef"], arrival: "day", seasick: "no" };
let n = 0;
function test(name, fn) { fn(); n++; console.log("✓ " + name); }

test("数据完整：每座岛都有星级、交通、餐标和环礁", () => {
  assert.ok(islands.length > 100);
  islands.forEach((i) => {
    assert.ok([4, 5, 6, 7].includes(i.star), i.zh);
    assert.ok(i.transfer.length && i.meals.length && i.atoll, i.zh);
  });
});

test("预算上限会排除超预算和无报价的岛", () => {
  const r = MI.recommend(islands, { ...base, budget: 15000 }, 2026);
  assert.ok(r.length > 0);
  r.forEach((x) => assert.ok(x.isl.price && x.isl.price <= 15000));
});

test("带孩子时排除成人岛和限龄岛", () => {
  const r = MI.recommend(islands, { ...base, group: "family" }, 2026);
  r.forEach((x) => assert.ok(!x.isl.ageLimit, x.isl.zh));
});

test("「有成人岛」不被当成成人岛", () => {
  const i = islands.find((x) => x.tags.includes("有成人岛"));
  if (i) assert.strictEqual(i.adults, false);
});

test("夜间落地时，只能水飞的岛会被提示并降分", () => {
  const only = islands.find((i) => !i.nightOk);
  const day = MI.score(only, base, 2026), night = MI.score(only, { ...base, arrival: "night" }, 2026);
  assert.ok(night.score < day.score);
  assert.ok(night.warn.some((w) => w.includes("马累住一晚")));
});

test("看重浮潜时，第一名的浮潜评级不低于中等偏上", () => {
  const r = MI.recommend(islands, { ...base, prefs: ["reef"] }, 2026);
  assert.ok(r[0].isl.reef >= 4);
});

test("匹配分在 1–99 之间", () => {
  MI.recommend(islands, { ...base, prefs: ["transfer", "ai", "quiet"] }, 2026)
    .forEach((x) => assert.ok(x.score >= 1 && x.score <= 99));
});
console.log(n + " 项通过");
