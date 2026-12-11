/* 界面组件：只负责把数据渲染成 HTML 字符串。 */
(function (root) {
  "use strict";
  var MI = root.MI = root.MI || /** @type {MINamespace} */ ({});
  var L = MI.LABEL;

  var esc = MI.esc = function (s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; });
  };
  function conf(level) {
    return '<span class="conf conf-' + level + '" title="数据置信度：' + { high: "高", mid: "中", low: "低" }[level] + '">' + { high: "高", mid: "中", low: "低" }[level] + "</span>";
  }
  MI.conf = conf;
  var yuan = MI.yuan = function (n) { return n ? "¥" + n.toLocaleString("en-US") : "暂无报价"; };
  var transferText = MI.transferText = function (i) {
    return i.transfer.map(function (t) { return L.transfer[t]; }).join(" / ") + (i.minutes ? " · 约 " + i.minutes + " 分钟" : "");
  };
  function mealChips(i) {
    return ["BB", "HB", "FB", "AI"].map(function (m) {
      return '<span class="meal' + (i.meals.indexOf(m) > -1 ? " on" : "") + '" title="' + L.meal[m] + '">' + m + "</span>";
    }).join("");
  }
  function reefMeter(n) {
    var s = '<span class="reef" role="img" aria-label="浮潜' + L.reef[n] + '">';
    for (var k = 1; k <= 5; k++) s += '<i class="' + (k <= n ? "d" + k : "") + '"></i>';
    return s + "</span>";
  }
  MI.facilities = function (i) {
    var f = [];
    if (i.poolWater) f.push("水屋泳池");
    if (i.poolSand) f.push("沙屋泳池");
    if (i.kidsPlay) f.push("儿童乐园");
    if (i.chinese) f.push("中文服务");
    if (i.trailing) f.push("拖尾沙滩");
    if (i.glass) f.push("玻璃地板");
    if (i.adults) f.push("成人岛");
    return f;
  };

  MI.card = function (isl, r, rank, inCompare) {
    var reasons = r ? r.good.slice(0, 3).map(function (g) { return '<li class="ok">' + esc(g) + "</li>"; }).join("") +
      r.warn.slice(0, 2).map(function (w) { return '<li class="warn">' + esc(w) + "</li>"; }).join("") : "";
    return '<article class="isle">' +
      '<button type="button" class="isle-media" data-detail="' + isl.id + '" aria-label="查看' + esc(isl.zh) + '详情">' +
      MI.islandArt(isl, "card") +
      '<span class="pill pill-star">' + L.star[isl.star] + "</span>" +
      '<span class="pill pill-price"><b>' + yuan(isl.price) + "</b>" + (isl.price ? " / 人" : "") + "</span>" +
      "</button>" +
      '<div class="isle-body">' +
      '<div class="isle-head"><div class="isle-name">' + (rank ? '<span class="rank">No. ' + rank + "</span>" : "") +
      "<h3>" + esc(isl.zh) + '</h3><p class="en">' + esc(isl.en) + "</p></div>" +
      (r ? '<div class="match"><b>' + r.score + "</b><span>匹配</span></div>" : "") + "</div>" +
      '<p class="isle-where">' + "<b>" + esc(isl.atoll || "环礁未标注") + "</b><span>" + transferText(isl) + "</span>" + "</p>" +
      '<dl class="metrics">' +
      "<div><dt>浮潜</dt><dd>" + reefMeter(isl.reef) + "<em>" + L.reef[isl.reef] + "</em></dd></div>" +
      '<div><dt>沙滩</dt><dd><span class="grade g' + isl.beach + '">' + isl.beach + "</span><em>" + isl.beach + " 级</em></dd></div>" +
      '<div class="wide"><dt>餐标</dt><dd class="meals">' + mealChips(isl) + "</dd></div>" +
      "</dl>" +
      (reasons ? '<ul class="reasons">' + reasons + "</ul>" : '<div class="tags">' + isl.tags.slice(0, 4).map(function (t) { return "<span>" + esc(t) + "</span>"; }).join("") + "</div>") +
      '<div class="isle-actions"><button type="button" class="btn btn-tinted btn-sm" data-detail="' + isl.id + '">查看详情</button>' +
      '<button type="button" class="btn btn-plain btn-sm" data-compare="' + isl.id + '" aria-pressed="' + !!inCompare + '">' + (inCompare ? "已加入对比" : "加入对比") + "</button></div>" +
      "</div></article>";
  };

  function n(v, unit) { return v != null ? v + unit : "—"; }

  MI.detail = function (i, inCompare) {
    var rows = [
      ["星级" + conf("mid"), L.star[i.star]],
      ["每人参考价（两人同住）" + conf("mid"), yuan(i.price)],
      ["环礁" + conf("high"), esc(i.atoll + (i.atollEn ? " · " + i.atollEn : ""))],
      ["上岛" + conf("high"), transferText(i)],
      ["餐标" + conf("high"), i.meals.map(function (m) { return L.meal[m]; }).join("、") || "未标注"],
      ["浮潜" + conf("mid"), reefMeter(i.reef) + " " + L.reef[i.reef]],
      ["沙滩" + conf("mid"), i.beach + " 级"],
      ["岛屿规模", esc(i.size || "未标注") + (i.rooms ? " · " + i.rooms + " 间房" : "")],
      ["沙屋 / 水屋", n(i.beachVillas, "") + " / " + n(i.waterVillas, " 间")],
      ["餐厅 / 酒吧", n(i.restaurants, "") + " / " + n(i.bars, " 个")],
      ["酒店集团", esc(i.group || "—")],
      ["开业或翻新", i.renovated ? i.renovated + " 年" : "—"]
    ];
    var f = MI.facilities(i);
    return '<div class="detail-media">' + MI.islandArt(i, "detail") + "</div>" +
      '<div class="detail-body"><p class="eyebrow">' + esc(i.atollEn || i.atoll || "Maldives") + "</p>" +
      "<h2>" + esc(i.zh) + '</h2><p class="en">' + esc(i.en) + (i.alias ? " · 别名 " + esc(i.alias) : "") + "</p>" +
      '<dl class="spec">' + rows.map(function (x) { return "<div><dt>" + x[0] + "</dt><dd>" + x[1] + "</dd></div>"; }).join("") + "</dl>" +
      (i.priceNote ? '<p class="note">参考价说明：' + esc(i.priceNote) + "</p>" : "") +
      (f.length ? "<h4>设施</h4><div class=\"tags\">" + f.map(function (t) { return "<span>" + t + "</span>"; }).join("") + "</div>" : "") +
      "<h4>特色</h4><div class=\"tags\">" + i.tags.map(function (t) { return "<span>" + esc(t) + "</span>"; }).join("") + "</div>" +
      (i.pros.length ? '<h4>优点</h4><ul class="list ok">' + i.pros.map(function (p) { return "<li>" + esc(p) + "</li>"; }).join("") + "</ul>" : "") +
      (i.cons.length ? '<h4>需要权衡</h4><ul class="list warn">' + i.cons.map(function (p) { return "<li>" + esc(p) + "</li>"; }).join("") + "</ul>" : "") +
      '<div class="detail-actions"><button type="button" class="btn btn-filled" data-compare="' + i.id + '" aria-pressed="' + !!inCompare + '">' +
      (inCompare ? "已加入对比" : "加入对比") + "</button>" +
      '<a class="btn btn-plain" href="' + MI.SOURCE.detail + i.id + '" target="_blank" rel="noopener">在马尔代夫研究院查看房型</a></div>' +
      '<p class="note">数据来源：' + MI.SOURCE.name + "公开页面。</p></div>";
  };

  MI.compareTable = function (items) {
    /** @type {Array<[string, (i: Island) => string]>} */
    var rows = [
      ["星级" + conf("mid"), function (i) { return L.star[i.star]; }],
      ["每人参考价" + conf("mid"), function (i) { return "<b>" + yuan(i.price) + "</b>" + (i.priceNote ? "<small>" + esc(i.priceNote) + "</small>" : ""); }],
      ["环礁" + conf("high"), function (i) { return esc(i.atoll || "—"); }],
      ["上岛" + conf("high"), function (i) { return transferText(i); }],
      ["餐标" + conf("high"), function (i) { return '<span class="meals">' + mealChips(i) + "</span>"; }],
      ["浮潜" + conf("mid"), function (i) { return reefMeter(i.reef) + "<small>" + L.reef[i.reef] + "</small>"; }],
      ["沙滩" + conf("mid"), function (i) { return i.beach + " 级"; }],
      ["岛屿规模", function (i) { return esc(i.size || "—") + (i.rooms ? "<small>" + i.rooms + " 间房</small>" : ""); }],
      ["沙屋 / 水屋", function (i) { return n(i.beachVillas, "") + " / " + n(i.waterVillas, " 间"); }],
      ["餐厅 / 酒吧", function (i) { return n(i.restaurants, "") + " / " + n(i.bars, " 个"); }],
      ["设施", function (i) { return MI.facilities(i).join("、") || "—"; }],
      ["开业或翻新", function (i) { return i.renovated || "—"; }],
      ["优点", function (i) { return i.pros.map(esc).join("<br>") || "—"; }],
      ["需要权衡", function (i) { return i.cons.map(esc).join("<br>") || "—"; }]
    ];
    return '<div class="detail-body"><p class="eyebrow">Compare</p><h2>岛屿对比</h2><div class="table-wrap"><table><thead><tr><th></th>' +
      items.map(function (i) { return '<td class="th-isle">' + MI.islandArt(i, "thumb") + "<b>" + esc(i.zh) + "</b><small>" + esc(i.en) + "</small></td>"; }).join("") +
      "</tr></thead><tbody>" +
      rows.map(function (r) { return "<tr><th>" + r[0] + "</th>" + items.map(function (i) { return "<td>" + r[1](i) + "</td>"; }).join("") + "</tr>"; }).join("") +
      '</tbody></table></div><p class="note">数据来源：' + MI.SOURCE.name + "。参考价有时效，以实时报价为准。</p></div>";
  };

  MI.guideCard = function (g, idx) {
    return '<article class="guide-item"><header><h3>' + g.h +
      "</h3><p>" + g.sub + '</p></header><p class="plain"><b>大白话</b>' + g.plain + "</p><p>" + g.body +
      '</p><div class="case"><b>案例</b>' + g.c + '</div><p class="flip"><b>反过来看</b>' + g.flip + "</p></article>";
  };
})(typeof window !== "undefined" ? window : globalThis);
