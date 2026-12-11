/* 端到端功能测试：模拟 15 个用户场景。用法：node tests/e2e.js [截图目录]
 * 默认在本地起一个静态 HTTP 服务（与 GitHub Pages 相同的访问方式），S15 另测双击打开（file://）。
 * 环境变量 E2E_URL 可指向已部署的网址。
 * 依赖 playwright。每个场景输出“通过/失败 + 证据”，全部通过时退出码为 0。 */
const { chromium, devices } = require("playwright");
const path = require("path");
const http = require("http");
const fs = require("fs");
const ROOT = path.resolve(__dirname, "..");
const FILE_URL = "file://" + path.join(ROOT, "index.html");
let URL = process.env.E2E_URL || "";

/* 极简静态服务：只读仓库内文件 */
function serve() {
  const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml" };
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(req.url.split("?")[0]).replace(/^\/+/, "") || "index.html";
    const file = path.join(ROOT, rel);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "Content-Type": (types[path.extname(file)] || "application/octet-stream") + "; charset=utf-8" });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((r) => server.listen(0, "127.0.0.1", () => r(server)));
}
const OUT = process.argv[2] || null;
if (OUT) require("fs").mkdirSync(OUT, { recursive: true });

const results = [];
function check(cond, msg, evidence) { if (!cond) throw new Error(msg + (evidence !== undefined ? "｜实际：" + JSON.stringify(evidence) : "")); }

async function open(browser, opts, hooks) {
  hooks = hooks || {};
  const ctx = await browser.newContext(opts || { viewport: { width: 1280, height: 860 } });
  if (hooks.setup) await hooks.setup(ctx);
  const page = await ctx.newPage();
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && !hooks.allowConsoleErrors && page.errors.push(m.text()));
  // 数据脚本是动态插入的，会推迟 load 事件；只等 DOM 就绪，才能观察到“数据未到”的状态
  await page.goto(hooks.url || URL, { waitUntil: hooks.noReady ? "domcontentloaded" : "load" });
  if (!hooks.noReady) await page.waitForSelector("html[data-ready]", { timeout: 10000 });
  return page;
}

/* 在页面里取数据：派生后的岛屿表 */
const islandsById = (page, ids) => page.evaluate((ids) => {
  const all = MI.derive(window.ISLANDS);
  return ids.map((id) => all.find((i) => i.id === Number(id)));
}, ids);

async function answerQuiz(page, a) {
  const pick = async (v) => page.click(`#quizBody .option[data-v="${v}"]`);
  await pick(a.group); await page.click("#nextBtn");
  await pick(String(a.budget)); await page.click("#nextBtn");
  for (const p of a.prefs) await pick(p);
  await page.click("#nextBtn");
  await pick(a.arrival); await page.click("#nextBtn");
  await pick(a.seasick); await page.click("#nextBtn");
  await page.waitForSelector("#results:not([hidden])");
}
const resultIds = (page) => page.$$eval("#results .isle .isle-media", (els) => els.map((e) => Number(e.dataset.detail)));
const resultScores = (page) => page.$$eval("#results .match b", (els) => els.map((e) => Number(e.textContent)));
const gridIds = (page) => page.$$eval("#grid .isle .isle-media", (els) => els.map((e) => Number(e.dataset.detail)));
const countText = (page) => page.textContent("#count");

async function noOverflow(page) {
  return page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
}

async function run(name, who, fn, browser, opts, hooks) {
  const page = await open(browser, opts, hooks);
  const t0 = Date.now();
  const ev = [];
  try {
    await fn(page, ev);
    check(page.errors.length === 0, "页面有报错", page.errors);
    results.push({ name, who, ok: true, ev, ms: Date.now() - t0 });
  } catch (e) {
    results.push({ name, who, ok: false, ev, err: e.message, ms: Date.now() - t0 });
  }
  if (OUT) await page.screenshot({ path: path.join(OUT, "s" + (results.length) + ".png") }).catch(() => {});
  await page.context().close();
}

(async () => {
  let server = null;
  if (!URL) { server = await serve(); URL = "http://127.0.0.1:" + server.address().port + "/index.html"; }
  console.log("测试地址：" + URL);
  const browser = await chromium.launch();

  /* 1 蜜月情侣：2.5 万预算，看重沙滩、泳池、安静 */
  await run("S1 蜜月情侣按问卷选岛", "情侣，每人 2.5 万内，白天到", async (p, ev) => {
    await answerQuiz(p, { group: "couple", budget: 25000, prefs: ["beach", "pool", "quiet"], arrival: "day", seasick: "no" });
    const ids = await resultIds(p), sc = await resultScores(p), isl = await islandsById(p, ids);
    ev.push("推荐 " + ids.length + " 座：" + isl.map((i) => i.zh + "¥" + i.price).join("、"));
    check(ids.length === 6, "应展示 6 座", ids.length);
    check(isl.every((i) => i.price && i.price <= 25000), "有岛超出每人 2.5 万预算", isl.map((i) => i.price));
    check(sc.every((s, k) => k === 0 || s <= sc[k - 1]), "匹配分没有从高到低", sc);
    check(sc.every((s) => s >= 1 && s <= 99), "匹配分超出 1–99", sc);
    const summary = await p.textContent("#results .summary");
    check(/情侣/.test(summary) && /沙滩/.test(summary), "结果摘要没回显答案", summary);
    ev.push("匹配分：" + sc.join(" ≥ ") + "；摘要：" + summary.replace(/\s+/g, " ").trim());
  }, browser);

  /* 2 带娃家庭：不能推荐有年龄限制的岛 */
  await run("S2 带娃家庭排除成人岛", "家庭，每人 4 万内，要餐厅多、中文服务", async (p, ev) => {
    await answerQuiz(p, { group: "family", budget: 40000, prefs: ["variety", "chinese", "transfer"], arrival: "day", seasick: "mild" });
    const ids = await resultIds(p), isl = await islandsById(p, ids);
    ev.push("推荐：" + isl.map((i) => i.zh).join("、"));
    check(ids.length > 0, "家庭没有推荐结果");
    check(isl.every((i) => !i.ageLimit && !i.adults), "推荐里出现成人岛或有年龄限制的岛", isl.filter((i) => i.ageLimit || i.adults).map((i) => i.zh));
    const total = await p.evaluate(() => MI.recommend(MI.derive(window.ISLANDS), { group: "family", budget: 40000, prefs: ["variety", "chinese", "transfer"], arrival: "day", seasick: "mild" }));
    const leaked = total.filter((r) => r.isl.ageLimit || r.isl.adults).length;
    check(leaked === 0, "全部候选里仍有限龄岛", leaked);
    ev.push("全部候选 " + total.length + " 座，限龄岛 0 座");
  }, browser);

  /* 3 潜水爱好者：浮潜优先 */
  await run("S3 潜水爱好者看重屋礁", "潜水客，不设预算，只看浮潜", async (p, ev) => {
    await answerQuiz(p, { group: "diver", budget: 0, prefs: ["reef"], arrival: "unknown", seasick: "no" });
    const isl = await islandsById(p, await resultIds(p));
    ev.push("前 6 浮潜评级：" + isl.map((i) => i.zh + i.reef).join("、"));
    check(isl[0].reef >= 4, "第一名浮潜评级低于 4", isl[0].reef);
    const avg = isl.reduce((s, i) => s + i.reef, 0) / isl.length;
    const all = await p.evaluate(() => { const a = MI.derive(window.ISLANDS); return a.reduce((s, i) => s + i.reef, 0) / a.length; });
    check(avg > all, "推荐平均浮潜不高于全体平均", { avg, all });
    ev.push("推荐平均 " + avg.toFixed(2) + "，全体平均 " + all.toFixed(2));
  }, browser);

  /* 4 低预算 + 夜到 + 晕船：风险提示 */
  await run("S4 低预算、夜到、晕船", "每人 1.5 万内，15:00 后落地，很容易晕船", async (p, ev) => {
    await answerQuiz(p, { group: "friends", budget: 15000, prefs: ["transfer", "ai"], arrival: "night", seasick: "yes" });
    const ids = await resultIds(p), isl = await islandsById(p, ids);
    const empty = await p.$("#results .empty");
    if (!ids.length) { check(!!empty, "无结果时没有给出空状态提示"); ev.push("无结果，显示空状态"); return; }
    ev.push("推荐：" + isl.map((i) => i.zh + "¥" + i.price + "/" + i.transfer.join("+")).join("、"));
    check(isl.every((i) => i.price <= 15000), "超预算", isl.map((i) => i.price));
    const seaOnly = isl.filter((i) => i.transfer.length === 1 && i.transfer[0] === "seaplane");
    check(seaOnly.length === 0, "夜到用户的推荐里出现只能坐水上飞机的岛", seaOnly.map((i) => i.zh));
    const warns = await p.$$eval("#results .warn", (els) => els.map((e) => e.textContent));
    ev.push("风险提示 " + warns.length + " 条：" + warns.slice(0, 3).join("；"));
  }, browser);

  /* 5 问卷交互边界 */
  await run("S5 问卷交互与边界", "反复修改答案、多选超限、返回、重做", async (p, ev) => {
    check(await p.isDisabled("#nextBtn"), "未作答时“下一步”可点");
    check(await p.isDisabled("#prevBtn"), "第 1 步“上一步”可点");
    await p.click('#quizBody .option[data-v="couple"]');
    await p.click('#quizBody .option[data-v="family"]');
    const pressed = await p.$$eval('#quizBody .option[aria-pressed="true"]', (e) => e.map((x) => x.dataset.v));
    check(pressed.length === 1 && pressed[0] === "family", "单选改答案后状态不对", pressed);
    await p.click("#nextBtn"); await p.click('#quizBody .option[data-v="25000"]'); await p.click("#nextBtn");
    for (const v of ["reef", "beach", "ai", "pool"]) await p.click(`#quizBody .option[data-v="${v}"]`);
    const multi = await p.$$eval('#quizBody .option[aria-pressed="true"]', (e) => e.map((x) => x.dataset.v));
    check(multi.length === 3 && !multi.includes("pool"), "多选超过 3 项没有被拦住", multi);
    const order = await p.$$eval("#quizBody .order", (e) => e.map((x) => x.textContent));
    ev.push("多选第 4 项被忽略，排序标记：" + order.join(","));
    await p.click('#quizBody .option[data-v="reef"]');
    const order2 = await p.$$eval('#quizBody .option[aria-pressed="true"]', (e) => e.map((x) => x.dataset.v + x.querySelector(".order").textContent));
    check(order2.join() === "beach1,ai2", "取消第 1 项后顺序没有前移", order2);
    await p.click("#prevBtn");
    const kept = await p.$eval('#quizBody .option[aria-pressed="true"]', (e) => e.dataset.v);
    check(kept === "25000", "返回上一步后答案丢失", kept);
    check((await p.textContent("#stepNow")) === "2", "步骤计数不对");
    await p.click("#nextBtn"); await p.click("#nextBtn");
    await p.click('#quizBody .option[data-v="day"]'); await p.click("#nextBtn");
    check((await p.textContent("#nextBtn")).includes("查看推荐"), "最后一步按钮文案不对");
    await p.click('#quizBody .option[data-v="no"]'); await p.click("#nextBtn");
    await p.waitForSelector("#results:not([hidden])");
    await p.click("#redo");
    check((await p.textContent("#stepNow")) === "1", "“重新选择”没有回到第 1 步");
    ev.push("单选改答、多选上限、取消重排、返回保留、重新选择均正常");
  }, browser);

  /* 6 搜索 */
  await run("S6 搜索岛名、英文、别名、环礁", "知道岛名的回头客", async (p, ev) => {
    const q = async (s) => { await p.fill("#search", s); await p.waitForTimeout(80); return { n: await countText(p), ids: await gridIds(p) }; };
    let r = await q("库拉玛蒂");
    let isl = await islandsById(p, r.ids);
    check(isl.some((i) => i.id === 4), "中文名搜不到库拉玛蒂", isl.map((i) => i.zh)); ev.push("“库拉玛蒂” → " + r.n);
    r = await q("Kuramathi"); check(r.ids.includes(4), "英文名（大小写）搜不到"); ev.push("“Kuramathi” → " + r.n);
    r = await q("K岛"); check(r.ids.includes(4), "别名“K岛”搜不到"); ev.push("“K岛” → " + r.n);
    r = await q("芭环礁"); isl = await islandsById(p, r.ids);
    check(r.ids.length > 0 && isl.every((i) => (i.atoll + i.search).includes("芭")), "环礁搜索结果不符"); ev.push("“芭环礁” → " + r.n);
    r = await q("  "); check((await countText(p)).startsWith("177"), "纯空格搜索没有回到全部", await countText(p));
    r = await q("zzz不存在"); check(r.ids.length === 0 && !!(await p.$("#grid .empty")), "无结果时没有空状态"); ev.push("乱码 → 空状态");
    check(await p.isVisible("#clearFilters"), "有搜索词时没有“清除”按钮");
    await p.click("#clearFilters");
    check((await p.inputValue("#search")) === "" && (await countText(p)).startsWith("177"), "清除后没有恢复全部");
    ev.push("清除后恢复 177 座");
  }, browser);

  /* 7 组合筛选：组内 OR、组间 AND */
  await run("S7 组合筛选", "每人 1.5–2.5 万、全包、快艇上岛", async (p, ev) => {
    const chip = (id) => p.click(`#filters .chip[data-f="${id}"]`);
    await chip("p2"); await chip("AI"); await chip("speedboat");
    const verify = async () => {
      const ids = await p.evaluate(() => Array.from(document.querySelectorAll("#grid .isle-media")).map((e) => +e.dataset.detail));
      return p.evaluate((ids) => {
        const all = MI.derive(window.ISLANDS);
        const on = Array.from(document.querySelectorAll('#filters .chip[aria-pressed="true"]')).map((c) => c.dataset.f);
        const fs = MI.FILTERS.filter((f) => on.includes(f.id));
        const groups = [...new Set(fs.map((f) => f.g))];
        const ok = (i) => groups.every((g) => fs.filter((f) => f.g === g).some((f) => f.fn(i)));
        const expected = all.filter(ok).length;
        const bad = ids.map((id) => all.find((i) => i.id === id)).filter((i) => !ok(i)).map((i) => i.zh);
        return { shown: ids.length, expected, bad, count: document.querySelector("#count").textContent, badge: document.querySelector("#filterBadge").textContent };
      }, ids);
    };
    let v = await verify();
    ev.push("三项筛选：" + v.count + "，徽标 " + v.badge);
    check(v.bad.length === 0, "出现不符合筛选的岛", v.bad);
    check(v.count.startsWith(String(v.expected)), "计数与数据不一致", v);
    check(v.badge === "3", "筛选徽标数字不对", v.badge);
    const before = v.expected;
    await chip("seaplane");
    v = await verify();
    check(v.expected >= before && v.bad.length === 0, "同组多选不是“或”关系", { before, after: v.expected });
    ev.push("加选“水上飞机”（同组）后 " + before + " → " + v.expected + " 座");
    await chip("r5");
    v = await verify();
    check(v.bad.length === 0, "跨组叠加后出现不符的岛", v.bad);
    ev.push("再叠加“浮潜顶级”（跨组）后 " + v.expected + " 座");
    await p.selectOption("#atoll", { index: 1 });
    v = await verify();
    ev.push("再选环礁后计数 " + v.count + "，徽标 " + v.badge);
    check(v.badge === "6", "环礁下拉没计入徽标", v.badge);
    await p.click("#clearFilters");
    check((await countText(p)).startsWith("177") && (await p.textContent("#filterBadge")) === "", "清除全部筛选失败");
  }, browser);

  /* 8 排序 */
  await run("S8 排序", "想先看便宜的、再看浮潜最好的", async (p, ev) => {
    const take = async (sort, field) => {
      await p.selectOption("#sort", sort);
      const isl = await islandsById(p, await gridIds(p));
      return isl.map((i) => i[field]);
    };
    let a = await take("priceAsc", "price");
    const priced = a.filter(Boolean);
    check(priced.every((x, k) => k === 0 || x >= priced[k - 1]), "价格升序不对", a.slice(0, 10));
    check(a.indexOf(undefined) === -1 || a.slice(a.indexOf(undefined)).every((x) => !x), "无价格的岛没有排在最后");
    ev.push("价格升序前 5：" + a.slice(0, 5).join(", "));
    a = await take("priceDesc", "price"); check(a[0] >= a[1] && a[1] >= a[2], "价格降序不对", a.slice(0, 3)); ev.push("价格降序前 3：" + a.slice(0, 3).join(", "));
    a = await take("reef", "reef"); check(a.every((x, k) => k === 0 || x <= a[k - 1]), "浮潜排序不对"); ev.push("浮潜排序前 5：" + a.slice(0, 5).join(","));
    a = await take("transfer", "minutes"); const m = a.map((x) => x || 999);
    check(m.every((x, k) => k === 0 || x >= m[k - 1]), "上岛时间排序不对", a.slice(0, 8)); ev.push("上岛最快前 5（分钟）：" + a.slice(0, 5).join(","));
    a = await take("newest", "renovated"); ev.push("翻新最新前 3：" + a.slice(0, 3).join(","));
    await p.click('#filters .chip[data-f="s5"]');
    check((await p.inputValue("#sort")) === "newest", "筛选后排序被重置");
    const s5 = await islandsById(p, await gridIds(p));
    check(s5.every((x, k) => k === 0 || (x.renovated || 0) <= (s5[k - 1].renovated || 0)), "筛选后排序失效");
    ev.push("叠加“五星”筛选后排序保持");
  }, browser);

  /* 9 分页 + 下拉 + 懒加载插画 */
  await run("S9 浏览全部岛屿与插画加载", "随便逛逛，一直往下翻", async (p, ev) => {
    let n = (await gridIds(p)).length;
    check(n === 24, "首屏卡片不是 24 张", n);
    check(!(await p.isVisible("#clearFilters")), "没有筛选时却显示“清除全部筛选”");
    let clicks = 0;
    while (await p.isVisible("#more")) { await p.click("#more"); clicks++; if (clicks > 10) break; }
    n = (await gridIds(p)).length;
    check(n === 177, "翻到底不是 177 张", n);
    check(clicks === 7, "“再看更多”点击次数应为 7", clicks);
    check(!(await p.isVisible("#more")), "翻到底后“再看更多”仍显示", await p.textContent("#more"));
    ev.push("点 " + clicks + " 次“再看”后显示 " + n + " 张，按钮隐藏");
    const ids = await gridIds(p);
    check(new Set(ids).size === ids.length, "出现重复卡片");
    await p.locator("#grid .isle").nth(176).scrollIntoViewIfNeeded(); await p.waitForTimeout(800);
    const painted = await p.$$eval("#grid canvas.art[data-painted]", (e) => e.length);
    ev.push("滚到底后已绘制插画 " + painted + " 张（懒加载）");
    check(painted > 0 && painted < 177, "懒加载未生效", painted);
    const hero = await p.$("#heroArt canvas");
    check(!!hero, "首屏环礁没有画出来");
    await p.selectOption("#brand", { index: 1 });
    const brand = await p.inputValue("#brand");
    const isl = await islandsById(p, await gridIds(p));
    check(isl.length > 0 && isl.every((i) => i.group === brand), "酒店集团下拉筛选不符", brand);
    ev.push("集团“" + brand + "” → " + isl.length + " 座");
    const noPrice = await p.evaluate(() => window.ISLANDS.filter((i) => !i.price).length);
    ev.push("无价格数据的岛 " + noPrice + " 座（卡片不显示价格）");
  }, browser);

  /* 10 手机深色：详情 + 对比 */
  await run("S10 手机深色模式看详情和对比", "iPhone 用户晚上比较 3 座岛", async (p, ev) => {
    check(await noOverflow(p), "手机首屏出现横向滚动");
    await p.locator("#grid .isle").first().scrollIntoViewIfNeeded();
    await p.click("#grid .isle-actions [data-detail]");
    await p.waitForSelector("#sheet[open]");
    const h = await p.textContent("#sheetBody h2, #sheetBody h3");
    ev.push("打开详情：" + h.trim());
    check(await p.$eval("#sheetBody canvas.art", (c) => c.hasAttribute("data-painted")), "详情插画没有立即绘制");
    await p.keyboard.press("Escape"); await p.waitForTimeout(200);
    check(!(await p.$("#sheet[open]")), "Esc 不能关闭详情");
    const btns = p.locator("#grid [data-compare]");
    for (let k = 0; k < 4; k++) await btns.nth(k).click();
    const msg = await p.textContent("#compareText");
    check(/最多对比 3 座/.test(msg), "第 4 座没有被拦住", msg);
    ev.push("加第 4 座提示：" + msg);
    check(!(await p.isDisabled("#compareOpen")), "已选 3 座但对比按钮不可点");
    await p.click("#compareOpen"); await p.waitForSelector("#sheet[open]");
    const cols = await p.$$eval("#sheetBody .th-isle", (e) => e.length);
    check(cols === 3, "对比表不是 3 列", cols);
    const ofl = await p.evaluate(() => { const b = document.querySelector("#sheetBody"); return b.scrollWidth - b.clientWidth; });
    ev.push("对比表 3 列，弹层内横向溢出 " + ofl + "px");
    await p.click("#sheetClose");
    check(!(await p.$("#sheet[open]")), "关闭按钮无效");
    await btns.nth(0).click();
    check((await p.textContent("#compareText")).startsWith("2 / 3"), "移除一座后计数不对", await p.textContent("#compareText"));
    await p.click("#compareClear");
    check(await p.isHidden("#compareBar"), "清空后对比栏没有隐藏");
    const dark = await p.evaluate(() => getComputedStyle(document.body).backgroundColor);
    ev.push("深色背景色 " + dark + "；清空后对比栏隐藏");
    check(await noOverflow(p), "操作后出现横向滚动");
  }, browser, { ...devices["iPhone 13"], colorScheme: "dark" });

  /* 11 慢网：数据晚到时，问卷先能用，列表显示加载中 */
  await run("S11 慢网下先用问卷", "地铁里网络很差的用户", async (p, ev) => {
    const t0 = Date.now();
    await p.waitForSelector("#quizBody .option");
    const loading = await p.textContent("#grid");
    check(/正在加载/.test(loading), "数据未到时列表没有显示“加载中”", loading);
    ev.push("数据未到时列表显示：" + loading.trim());
    await p.click('#quizBody .option[data-v="couple"]'); await p.click("#nextBtn");
    check((await p.textContent("#stepNow")) === "2", "数据未到时问卷不能前进");
    ev.push("数据未到时问卷已可作答（" + (Date.now() - t0) + "ms）");
    await p.click('#quizBody .option[data-v="0"]'); await p.click("#nextBtn");
    await p.click('#quizBody .option[data-v="reef"]'); await p.click("#nextBtn");
    await p.click('#quizBody .option[data-v="day"]'); await p.click("#nextBtn");
    await p.click('#quizBody .option[data-v="no"]'); await p.click("#nextBtn");
    const btn = await p.textContent("#nextBtn");
    ev.push("数据未到时点“查看推荐”，按钮显示：" + btn);
    await p.waitForSelector("#results .isle", { timeout: 10000 });
    check((await p.$$("#results .isle")).length === 6, "数据到达后没有出推荐");
    await p.waitForSelector("html[data-ready]");
    check((await countText(p)).startsWith("177"), "数据到达后列表没有填充");
    ev.push("数据到达后（约 " + (Date.now() - t0) + "ms）推荐 6 座，列表 177 座");
  }, browser, null, {
    noReady: true,
    setup: (ctx) => ctx.route(/data\.js$/, async (route) => { await new Promise((r) => setTimeout(r, 2500)); await route.continue(); })
  });

  /* 12 数据加载失败：给出明确提示，不白屏 */
  await run("S12 数据加载失败", "断网的用户", async (p, ev) => {
    await p.waitForFunction(() => /没有加载成功/.test(document.querySelector("#grid").textContent), null, { timeout: 8000 });
    ev.push("列表提示：" + (await p.textContent("#grid")).trim());
    check(await p.isVisible("#quizBody .option"), "数据失败时问卷也不可用");
    for (const v of ["couple", "0", "reef", "day", "no"]) { await p.click(`#quizBody .option[data-v="${v}"]`); await p.click("#nextBtn"); }
    await p.waitForFunction(() => /没有加载成功/.test(document.querySelector("#results").textContent));
    check(!(await p.isDisabled("#nextBtn")), "失败后“查看推荐”按钮一直不可点");
    ev.push("推荐区也给出同样提示，按钮恢复可点");
  }, browser, null, {
    noReady: true, allowConsoleErrors: true,
    setup: (ctx) => ctx.route(/data\.js$/, (route) => route.abort())
  });

  /* 13 插画在后台线程渲染，主线程不长时间卡住 */
  await run("S13 插画后台渲染", "快速滑动列表的用户", async (p, ev) => {
    const mode = await p.evaluate(() => MI.artMode());
    check(mode === "worker", "插画没有使用 Web Worker", mode);
    // 记录滑动期间主线程最长阻塞
    await p.evaluate(() => {
      window.__long = 0;
      new PerformanceObserver((l) => l.getEntries().forEach((e) => { window.__long = Math.max(window.__long, e.duration); })).observe({ entryTypes: ["longtask"] });
    });
    while (await p.isVisible("#more")) await p.click("#more");
    for (let k = 0; k < 177; k += 6) { await p.locator("#grid .isle").nth(k).scrollIntoViewIfNeeded(); }
    await p.waitForTimeout(1500);
    const st = await p.evaluate(() => ({ drawn: document.querySelectorAll("#grid canvas.art[data-drawn]").length, long: Math.round(window.__long) }));
    ev.push("模式：" + mode + "；滑完 177 张后已画 " + st.drawn + " 张；主线程最长阻塞 " + st.long + "ms");
    check(st.drawn >= 150, "插画没有画完", st.drawn);
    check(st.long < 120, "主线程阻塞过长", st.long);
    await p.waitForSelector("#heroArt canvas[data-drawn]");
  }, browser);

  /* 14 不支持 Worker 的旧浏览器：回退到主线程 */
  await run("S14 旧浏览器回退", "用不支持 OffscreenCanvas 的浏览器", async (p, ev) => {
    const mode = await p.evaluate(() => MI.artMode());
    check(mode === "main", "回退模式不对", mode);
    await p.locator("#grid .isle").first().scrollIntoViewIfNeeded();
    await p.waitForSelector("#grid canvas.art[data-drawn]", { timeout: 8000 });
    await p.waitForSelector("#heroArt canvas[data-drawn]", { timeout: 8000 });
    await p.click("#grid .isle-actions [data-detail]");
    await p.waitForSelector("#sheetBody canvas.art[data-drawn]", { timeout: 8000 });
    ev.push("模式：" + mode + "；卡片、首屏、详情插画都画出来了");
  }, browser, null, { setup: (ctx) => ctx.addInitScript(() => { delete window.OffscreenCanvas; }) });


  /* 15 双击打开：file:// 下数据、问卷、插画都能用 */
  await run("S15 双击 index.html 打开", "下载了源码、直接双击打开的用户", async (p, ev) => {
    check((await countText(p)).startsWith("177"), "file:// 下数据没有加载", await countText(p));
    const mode = await p.evaluate(() => MI.artMode());
    await p.locator("#grid .isle").first().scrollIntoViewIfNeeded();
    await p.waitForSelector("#grid canvas.art[data-drawn]", { timeout: 8000 });
    await answerQuiz(p, { group: "couple", budget: 25000, prefs: ["beach"], arrival: "day", seasick: "no" });
    check((await resultIds(p)).length === 6, "file:// 下推荐失败");
    ev.push("file:// 下数据 177 座、插画模式 " + mode + "、推荐 6 座");
  }, browser, null, { url: FILE_URL });

  await browser.close();
  if (server) server.close();
  const pass = results.filter((r) => r.ok).length;
  for (const r of results) {
    console.log((r.ok ? "✓ " : "✗ ") + r.name + "（" + r.who + "，" + r.ms + "ms）");
    r.ev.forEach((e) => console.log("    · " + e));
    if (!r.ok) console.log("    ✗ " + r.err);
  }
  console.log("\n" + pass + " / " + results.length + " 个场景通过");
  require("fs").writeFileSync(path.join(OUT || "/tmp", "e2e-results.json"), JSON.stringify(results, null, 2));
  process.exit(pass === results.length ? 0 : 1);
})();
