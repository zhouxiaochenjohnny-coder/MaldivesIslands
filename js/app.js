/* 入口：状态与事件。依赖 config.js、scoring.js、art.js、ui.js。
 * data.js（约 210KB）不在 HTML 里同步加载，而由 loadData() 动态插入 <script>：
 * 问卷、首屏和指南先可用，数据到达后再填充列表。用 <script> 而不用 fetch(JSON)，
 * 是为了双击 index.html（file://）时也能工作。 */
(function () {
  "use strict";
  var MI = window.MI;
  /** @type {Island[]} */
  var ISLANDS = [];
  var DATA_URL = "js/data.js";

  /** 动态加载数据脚本；已存在时直接完成 */
  function loadData() {
    return new Promise(function (resolve, reject) {
      if (window.ISLANDS) return resolve(undefined);
      var s = document.createElement("script");
      s.src = DATA_URL;
      s.onload = function () { window.ISLANDS ? resolve(undefined) : reject(new Error("数据为空")); };
      s.onerror = function () { reject(new Error("数据加载失败")); };
      document.head.appendChild(s);
    });
  }
  var ready = loadData().then(function () { ISLANDS = MI.derive(window.ISLANDS); });
  var $ = function (s) { return document.querySelector(s); };
  var $$ = function (s) { return Array.prototype.slice.call(document.querySelectorAll(s)); };

  var state = {
    step: 0,
    answers: { group: null, budget: null, prefs: [], arrival: null, seasick: null },
    active: {},
    shown: 0,
    compare: []
  };
  var PAGE = 24;
  state.shown = PAGE;

  /* ---------- 问卷 ---------- */
  function renderStep() {
    var s = MI.STEPS[state.step], a = state.answers;
    $("#stepNow").textContent = state.step + 1;
    $("#stepAll").textContent = MI.STEPS.length;
    $$("#stepDots i").forEach(function (d, k) { d.className = k < state.step ? "done" : k === state.step ? "now" : ""; });
    var html = "<h3>" + s.title + '</h3><p class="hint">' + s.hint + '</p><div class="options' + (s.type === "multi" ? " multi" : "") + '">';
    s.options.forEach(function (o) {
      var on = s.type === "multi" ? a.prefs.indexOf(o.v) > -1 : a[s.key] === o.v;
      var order = s.type === "multi" && on ? '<span class="order">' + (a.prefs.indexOf(o.v) + 1) + "</span>" : "";
      html += '<button type="button" class="option" data-v="' + o.v + '" aria-pressed="' + on + '">' + order + "<strong>" + o.t + "</strong>" +
        (o.d ? "<small>" + o.d + "</small>" : "") + "</button>";
    });
    $("#quizBody").innerHTML = html + "</div>";
    $("#prevBtn").disabled = state.step === 0;
    $("#nextBtn").textContent = state.step === MI.STEPS.length - 1 ? "查看推荐" : "下一步";
    $("#nextBtn").disabled = s.type === "multi" ? a.prefs.length === 0 : a[s.key] === null;
  }

  $("#quizBody").addEventListener("click", function (e) {
    var btn = e.target.closest(".option");
    if (!btn) return;
    var s = MI.STEPS[state.step], a = state.answers;
    var v = s.key === "budget" ? Number(btn.dataset.v) : btn.dataset.v;
    if (s.type === "multi") {
      var i = a.prefs.indexOf(v);
      if (i > -1) a.prefs.splice(i, 1); else if (a.prefs.length < s.max) a.prefs.push(v);
    } else {
      a[s.key] = v;
    }
    renderStep();
  });
  $("#prevBtn").addEventListener("click", function () { if (state.step > 0) { state.step--; renderStep(); } });
  $("#nextBtn").addEventListener("click", function () {
    if (state.step < MI.STEPS.length - 1) { state.step++; renderStep(); return; }
    var btn = $("#nextBtn");
    btn.disabled = true; btn.textContent = "正在加载数据…";
    ready.then(showResults, showDataError).then(renderStep);
  });

  function optionLabel(stepIdx, v) { return MI.STEPS[stepIdx].options.filter(function (o) { return o.v === v; })[0].t; }

  function showResults() {
    var a = state.answers;
    var list = MI.recommend(ISLANDS, a);
    var box = $("#results");
    box.hidden = false;
    var head = '<header class="results-head"><div><p class="eyebrow">Your shortlist</p><h2>为你推荐</h2></div><p class="summary">' +
      optionLabel(0, a.group) + " · 每人" + optionLabel(1, a.budget) + " · " + a.prefs.map(function (p) { return optionLabel(2, p); }).join(" › ") +
      ' <button type="button" class="btn btn-plain btn-sm" id="redo">重新选择</button></p></header>';
    box.innerHTML = head + (list.length
      ? '<div class="grid">' + list.slice(0, 6).map(function (r, i) { return MI.card(r.isl, r, i + 1, inCompare(r.isl.id)); }).join("") + "</div>" +
        '<p class="note">共 ' + list.length + " 座岛符合条件，这里展示前 6 座。匹配分由本站算法根据你的回答计算，只反映偏好吻合度。</p>"
      : '<div class="empty">没有完全符合条件的岛。试试放宽预算，或换一个同行人选项。</div>');
    MI.paintArt(box);
    $("#redo").addEventListener("click", function () { state.step = 0; renderStep(); $("#quiz").scrollIntoView({ behavior: "smooth" }); });
    box.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  /* ---------- 浏览与筛选 ---------- */
  var groups = [];
  MI.FILTERS.forEach(function (f) { if (groups.indexOf(f.g) === -1) groups.push(f.g); });
  $("#filters").innerHTML = groups.map(function (g) {
    return '<fieldset class="facet"><legend>' + g + "</legend><div>" + MI.FILTERS.filter(function (f) { return f.g === g; }).map(function (f) {
      return '<button type="button" class="chip" data-f="' + f.id + '" aria-pressed="false">' + f.t + "</button>";
    }).join("") + "</div></fieldset>";
  }).join("");
  $("#filters").addEventListener("click", function (e) {
    var c = e.target.closest(".chip");
    if (!c) return;
    state.active[c.dataset.f] = !state.active[c.dataset.f];
    c.setAttribute("aria-pressed", state.active[c.dataset.f]);
    resetAndRender();
  });

  function uniq(arr) { return arr.filter(function (v, i) { return v && arr.indexOf(v) === i; }).sort(function (a, b) { return a.localeCompare(b, "zh"); }); }
  function fillSelect(sel, label, values) {
    sel.innerHTML = '<option value="">' + label + "</option>" + values.map(function (v) { return '<option value="' + MI.esc(v) + '">' + MI.esc(v) + "</option>"; }).join("");
    sel.addEventListener("change", resetAndRender);
  }
  $("#sort").innerHTML = MI.SORTS.map(function (s) { return '<option value="' + s.id + '">' + s.t + "</option>"; }).join("");
  $("#sort").addEventListener("change", function () { renderGrid(); });
  $("#search").addEventListener("input", resetAndRender);
  $("#clearFilters").addEventListener("click", function () {
    state.active = {};
    $$("#filters .chip").forEach(function (c) { c.setAttribute("aria-pressed", "false"); });
    $("#atoll").value = ""; $("#brand").value = ""; $("#search").value = "";
    resetAndRender();
  });

  function resetAndRender() { state.shown = PAGE; renderGrid(); }

  function filtered() {
    var q = $("#search").value.trim().toLowerCase();
    var on = MI.FILTERS.filter(function (f) { return state.active[f.id]; });
    var atoll = $("#atoll").value, brand = $("#brand").value;
    var list = ISLANDS.filter(function (i) {
      if (q && i.search.indexOf(q) === -1) return false;
      if (atoll && i.atoll !== atoll) return false;
      if (brand && i.group !== brand) return false;
      return groups.every(function (g) {
        var fs = on.filter(function (f) { return f.g === g; });
        return !fs.length || fs.some(function (f) { return f.fn(i); });
      });
    });
    var sorter = MI.SORTS.filter(function (s) { return s.id === $("#sort").value; })[0];
    return sorter && sorter.fn ? list.slice().sort(sorter.fn) : list;
  }

  /**
   * 渲染列表。append 为 true 时只追加新的一页（“再看更多”），不重写已有卡片：
   * 整块重写 177 张卡片会让主线程卡 100ms 以上，并丢掉已画好的插画。
   * @param {boolean} [append]
   */
  function renderGrid(append) {
    var list = filtered();
    var nActive = Object.keys(state.active).filter(function (k) { return state.active[k]; }).length +
      ($("#atoll").value ? 1 : 0) + ($("#brand").value ? 1 : 0);
    $("#count").textContent = list.length + " 座岛";
    $("#filterBadge").textContent = nActive ? nActive : "";
    $("#clearFilters").hidden = !nActive && !$("#search").value;
    var cards = function (from, to) { return list.slice(from, to).map(function (i) { return MI.card(i, null, 0, inCompare(i.id)); }).join(""); };
    if (append) $("#grid").insertAdjacentHTML("beforeend", cards(state.shown - PAGE, state.shown));
    else $("#grid").innerHTML = list.length ? cards(0, state.shown) : '<div class="empty">没有符合条件的岛。试试减少筛选条件。</div>';
    MI.paintArt($("#grid"));
    var rest = list.length - state.shown;
    $("#more").hidden = rest <= 0;
    $("#more").textContent = "再看 " + Math.min(PAGE, rest) + " 座 · 还剩 " + rest + " 座";
  }
  $("#more").addEventListener("click", function () { state.shown += PAGE; renderGrid(true); });

  /* ---------- 对比 ---------- */
  function inCompare(id) { return state.compare.indexOf(Number(id)) > -1; }
  function byId(id) { id = Number(id); return ISLANDS.filter(function (i) { return i.id === id; })[0]; }
  function toggleCompare(id) {
    id = Number(id);
    var k = state.compare.indexOf(id);
    if (k > -1) state.compare.splice(k, 1);
    else if (state.compare.length < 3) state.compare.push(id);
    else { $("#compareText").textContent = "最多对比 3 座岛，请先移除一座。"; return; }
    $("#compareBar").hidden = state.compare.length === 0;
    $("#compareText").innerHTML = "<b>" + state.compare.length + " / 3</b> " + state.compare.map(byId).map(function (x) { return MI.esc(x.zh); }).join("、");
    $("#compareOpen").disabled = state.compare.length < 2;
    $$('[data-compare="' + id + '"]').forEach(function (b) {
      var on = inCompare(id);
      b.setAttribute("aria-pressed", on);
      b.textContent = on ? "已加入对比" : "加入对比";
    });
  }

  /* ---------- 弹层 ---------- */
  var sheet = $("#sheet");
  function openSheet(html, wide) {
    $("#sheetBody").innerHTML = html;
    sheet.classList.toggle("wide", !!wide);
    if (typeof sheet.showModal === "function") sheet.showModal(); else sheet.setAttribute("open", "");
    $("#sheetBody").scrollTop = 0;
    MI.paintArt($("#sheetBody"), false);
  }
  function closeSheet() { if (sheet.close) sheet.close(); else sheet.removeAttribute("open"); }
  $("#sheetClose").addEventListener("click", closeSheet);
  sheet.addEventListener("click", function (e) { if (e.target === sheet) closeSheet(); });

  document.addEventListener("click", function (e) {
    var t = /** @type {HTMLElement} */ (e.target);
    var d = /** @type {HTMLElement} */ (t.closest("[data-detail]"));
    if (d) return openSheet(MI.detail(byId(d.dataset.detail), inCompare(d.dataset.detail)));
    var c = /** @type {HTMLElement} */ (t.closest("[data-compare]"));
    if (c) toggleCompare(c.dataset.compare);
  });
  $("#compareOpen").addEventListener("click", function () { openSheet(MI.compareTable(state.compare.map(byId)), true); });
  $("#compareClear").addEventListener("click", function () { state.compare.slice().forEach(toggleCompare); });

  /* ---------- 初始化 ---------- */
  $("#guideList").innerHTML = MI.GUIDE.map(MI.guideCard).join("");
  renderStep();
  $("#count").textContent = "正在加载…";
  $("#grid").innerHTML = '<div class="empty" id="loading">正在加载岛屿数据…</div>';
  ready.then(function () {
    fillSelect($("#atoll"), "全部环礁", uniq(ISLANDS.map(function (i) { return i.atoll; })));
    fillSelect($("#brand"), "全部酒店集团", uniq(ISLANDS.map(function (i) { return i.group; })));
    $$("[data-count]").forEach(function (el) { el.textContent = String(ISLANDS.length); });
    $$("[data-updated]").forEach(function (el) { el.textContent = window.DATA_UPDATED; });
    renderGrid();
    document.documentElement.dataset.ready = "1";
  }, showDataError);

  /** 数据加载失败：列表和推荐区都给出明确提示 */
  function showDataError(err) {
    var msg = '<div class="empty">岛屿数据没有加载成功（' + MI.esc(err && err.message || "未知错误") +
      '）。请检查网络后刷新页面。</div>';
    $("#count").textContent = "";
    $("#grid").innerHTML = msg;
    if (state.step === MI.STEPS.length - 1) { var box = $("#results"); box.hidden = false; box.innerHTML = msg; }
  }
  // 首屏环礁较重（约 150ms），等首帧绘制后再画，避免阻塞首屏
  requestAnimationFrame(function () { setTimeout(function () { MI.atollArt($("#heroArt")); }, 0); });
})();
