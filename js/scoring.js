/* 派生字段与匹配打分。纯函数，不碰 DOM，可在 Node 中测试。 */
(function (root) {
  "use strict";
  var MI = root.MI = root.MI || /** @type {MINamespace} */ ({});

  var BEACH = { A: 5, B: 4, C: 3 };
  var UNIQUE_RE = /海底|鲸鲨|蝠鲼|玻璃|滑梯|天文|影院/;
  var PREF_WEIGHT = [1.5, 1.2, 1];

  /**
   * 给每座岛补上推导字段（原地修改并返回同一个数组）
   * @param {any[]} islands
   * @returns {Island[]}
   */
  MI.derive = function (islands) {
    islands.forEach(function (i) {
      i.beachScore = BEACH[i.beach] || 3;
      // 「有成人岛」只是岛上有成人区，不算成人岛；「只接受 8 岁以上」是限龄，不是成人岛
      i.adults = i.tags.some(function (t) { return /成人酒店|^成人岛$|(1[2-9]|[2-9]\d)岁以上/.test(t); });
      i.ageLimit = i.adults || i.tags.some(function (t) { return /\d+岁以上/.test(t); });
      i.honeymoon = i.tags.some(function (t) { return /蜜月|婚纱/.test(t); });
      i.aiOnly = i.meals.length === 1 && i.meals[0] === "AI";
      i.nightOk = i.transfer.indexOf("speedboat") > -1 || i.transfer.indexOf("domestic") > -1;
      i.unique = i.tags.filter(function (t) { return UNIQUE_RE.test(t); });
      i.search = [i.zh, i.en, i.alias, i.atoll, i.atollEn, i.group, i.tags.join("")].join(" ").toLowerCase();
    });
    return islands;
  };

  /* 返回 null 表示被硬条件排除；否则返回 { score, good, warn } */
  MI.score = function (isl, a, thisYear) {
    var R = MI.LABEL.reef;
    var pts = 50, good = [], warn = [];
    thisYear = thisYear || new Date().getFullYear();

    if (a.budget && (!isl.price || isl.price > a.budget)) return null;
    if (a.group === "family" && isl.ageLimit) return null;

    (a.prefs || []).forEach(function (p, idx) {
      var w = PREF_WEIGHT[idx] || 1, d = 0;
      if (p === "reef") { d = (isl.reef - 3) * 8; if (isl.reef >= 4) good.push("浮潜" + R[isl.reef]); }
      if (p === "beach") {
        d = (isl.beachScore - 4) * 8 + (isl.trailing ? 6 : 0);
        if (isl.beach === "A") good.push(isl.trailing ? "A 级沙滩，有拖尾沙滩" : "A 级沙滩");
      }
      if (p === "transfer") {
        var m = isl.minutes || 45;
        d = (45 - m) / 2.5 + (isl.transfer.indexOf("speedboat") > -1 ? 4 : 0);
        if (m <= 30) good.push("上岛约 " + m + " 分钟");
      }
      if (p === "ai") { d = isl.meals.indexOf("AI") > -1 ? 12 : -8; if (d > 0) good.push(isl.aiOnly ? "标配一价全包" : "可选一价全包"); }
      if (p === "pool") {
        d = (isl.poolWater ? 7 : 0) + (isl.poolSand ? 5 : 0) - (isl.poolWater || isl.poolSand ? 0 : 10);
        if (isl.poolWater || isl.poolSand) good.push("有私人泳池房型");
      }
      if (p === "quiet") {
        d = isl.size === "小型" ? 10 : isl.size === "大型" ? -5 : 2;
        if (isl.rooms && isl.rooms < 80) { d += 4; good.push("仅 " + isl.rooms + " 间房，人少安静"); }
      }
      if (p === "variety") { var r = isl.restaurants || 0; d = r >= 6 ? 10 : r >= 3 ? 3 : -6; if (r >= 6) good.push(r + " 家餐厅"); }
      if (p === "chinese") { d = isl.chinese ? 10 : -6; if (isl.chinese) good.push("有中文服务"); }
      if (p === "new") {
        var y = isl.renovated || 2000;
        d = y >= thisYear - 3 ? 12 : y >= thisYear - 8 ? 4 : -6;
        if (y >= thisYear - 3) good.push(y + " 年开业或翻新");
      }
      pts += d * w;
    });

    if (a.group === "couple") {
      if (isl.adults) { pts += 8; good.push("成人岛，没有孩子打扰"); }
      if (isl.honeymoon) pts += 4;
    }
    if (a.group === "family") {
      if (isl.kidsPlay) { pts += 12; good.push("有儿童乐园"); } else warn.push("未标注儿童乐园，需要全程自己带娃");
      if (isl.meals.indexOf("AI") > -1) pts += 3;
    }
    if (a.group === "friends") {
      if ((isl.restaurants || 0) >= 5) pts += 4;
      if (isl.chinese) pts += 4;
    }
    if (a.group === "diver") {
      pts += (isl.reef - 3) * 6;
      if (isl.reef && isl.reef <= 2) warn.push("浮潜" + R[isl.reef] + "，要坐船出海");
    }
    if (isl.unique.length) good.push("特色：" + isl.unique.join("、"));

    if (a.arrival === "night") {
      if (!isl.nightOk) { pts -= 12; warn.push("只能坐水上飞机，夜间停飞，通常要在马累住一晚"); }
      else if (isl.transfer.indexOf("speedboat") > -1) { pts += 4; good.push("快艇夜间也能上岛"); }
      else warn.push("内飞有晚班，但需确认能衔接快艇");
    }
    var boatOnly = isl.transfer.length === 1 && isl.transfer[0] === "speedboat";
    if (boatOnly && (isl.minutes || 0) > 40) {
      if (a.seasick === "yes") { pts -= 12; warn.push("快艇约 " + isl.minutes + " 分钟，晕船者需备药"); }
      if (a.seasick === "mild") pts -= 5;
    }
    return { isl: isl, score: Math.max(1, Math.min(99, Math.round(pts))), good: good, warn: warn };
  };

  MI.recommend = function (islands, a, thisYear) {
    return islands.map(function (i) { return MI.score(i, a, thisYear); }).filter(Boolean)
      .sort(function (x, y) { return y.score - x.score || (x.isl.price || 1e9) - (y.isl.price || 1e9); });
  };

  if (typeof module !== "undefined") module.exports = MI;
})(typeof window !== "undefined" ? window : globalThis);
