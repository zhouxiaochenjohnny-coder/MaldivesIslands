/* 俯瞰岛屿插画：按岛屿数据确定性生成 SVG。
 * 岛屿规模 → 岛的大小与长宽比；沙滩等级 → 沙色；浮潜评级 → 珊瑚礁带的清晰度；
 * 水屋数量 → 栈桥与水屋个数；拖尾沙滩 → 沙洲。插画颜色表现海水本身，两种主题下保持一致。
 */
(function (root) {
  "use strict";
  var MI = root.MI = root.MI || {};

  var SAND = { A: "#FBF6EA", B: "#F1E4C8", C: "#E4D2AA" };
  var GREEN = ["#2E7A57", "#3C8D63", "#4FA272"];

  function rng(seed) {
    var s = (seed * 2654435761) >>> 0 || 1;
    return function () { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  }

  /* 闭合平滑曲线：Catmull-Rom 转三次贝塞尔 */
  function smooth(pts) {
    var n = pts.length, d = "M" + pts[0][0].toFixed(1) + " " + pts[0][1].toFixed(1);
    for (var i = 0; i < n; i++) {
      var p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
      d += "C" + (p1[0] + (p2[0] - p0[0]) / 6).toFixed(1) + " " + (p1[1] + (p2[1] - p0[1]) / 6).toFixed(1) + " " +
        (p2[0] - (p3[0] - p1[0]) / 6).toFixed(1) + " " + (p2[1] - (p3[1] - p1[1]) / 6).toFixed(1) + " " +
        p2[0].toFixed(1) + " " + p2[1].toFixed(1);
    }
    return d + "Z";
  }

  /* 同一套噪声生成同心的多层轮廓，保证礁、潟湖、沙、林地彼此套合 */
  function shape(rand, n) {
    var noise = [];
    for (var i = 0; i < n; i++) noise.push(rand() - 0.5);
    return function (cx, cy, r, ex, rot, amp) {
      var pts = [];
      for (var k = 0; k < n; k++) {
        var a = k / n * Math.PI * 2, rr = r * (1 + noise[k] * amp);
        var x = Math.cos(a) * rr * ex, y = Math.sin(a) * rr;
        pts.push([cx + x * Math.cos(rot) - y * Math.sin(rot), cy + x * Math.sin(rot) + y * Math.cos(rot)]);
      }
      return smooth(pts);
    };
  }

  MI.islandSVG = function (isl, opts) {
    opts = opts || {};
    var rand = rng(isl.id * 97 + 13);
    var W = 320, H = 180, cx = 160 + (rand() - 0.5) * 30, cy = 92 + (rand() - 0.5) * 14;
    var size = isl.size === "小型" ? 0 : isl.size === "大型" ? 2 : 1;
    var r = [21, 28, 34][size] + rand() * 4;
    var ex = [1.05, 1.25, 1.9][size] + rand() * [0.3, 0.4, 0.7][size];
    var rot = (rand() - 0.5) * 1.2;
    var f = shape(rand, 12);
    var id = "i" + isl.id + (opts.suffix || "");
    var reefOpacity = 0.18 + (isl.reef || 2) * 0.09;

    var s = '<svg class="art" viewBox="0 0 ' + W + " " + H + '" preserveAspectRatio="xMidYMid slice" role="img" aria-label="' +
      (isl.zh || "") + '俯瞰示意图">' +
      "<defs>" +
      '<radialGradient id="' + id + 'w" cx="' + (cx / W * 100).toFixed(0) + '%" cy="50%" r="75%">' +
      '<stop offset="0" stop-color="#1FA3B5"/><stop offset=".55" stop-color="#0E6F8F"/><stop offset="1" stop-color="#083E5C"/></radialGradient>' +
      '<radialGradient id="' + id + 'l" cx="50%" cy="45%" r="60%"><stop offset="0" stop-color="#B5F0E6"/><stop offset="1" stop-color="#4CCBCB"/></radialGradient>' +
      '<linearGradient id="' + id + 's" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".22"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></linearGradient>' +
      '<filter id="' + id + 'b" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="3.5"/></filter>' +
      "</defs>" +
      '<rect width="' + W + '" height="' + H + '" fill="url(#' + id + 'w)"/>';

    // 珊瑚礁带：浮潜评级越高越清晰
    s += '<path d="' + f(cx, cy, r * 2.15, ex * 0.95, rot, 0.4) + '" fill="#7EE0E2" opacity="' + reefOpacity.toFixed(2) + '" filter="url(#' + id + 'b)"/>';
    for (var k = 0; k < (isl.reef || 1) * 7; k++) {
      var a = rand() * Math.PI * 2, rr = r * (1.75 + rand() * 0.35);
      var x = cx + Math.cos(a) * rr * ex * 0.95 * Math.cos(rot) - Math.sin(a) * rr * Math.sin(rot);
      var y = cy + Math.cos(a) * rr * ex * 0.95 * Math.sin(rot) + Math.sin(a) * rr * Math.cos(rot);
      s += '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + (1 + rand() * 2.2).toFixed(1) + '" fill="#C9F4EE" opacity="' + (0.25 + rand() * 0.4).toFixed(2) + '"/>';
    }
    // 潟湖
    s += '<path d="' + f(cx, cy, r * 1.7, ex, rot, 0.3) + '" fill="url(#' + id + 'l)" opacity=".92"/>';

    // 栈桥与水屋
    var villas = isl.waterVillas ? Math.max(3, Math.min(14, Math.round(isl.waterVillas / 7))) : 0;
    if (villas) {
      var side = rand() > 0.5 ? 1 : -1;
      var jx = cx + side * r * ex * 0.85, jy = cy + (rand() - 0.5) * r * 0.6;
      var ex2 = jx + side * r * 1.1, ey2 = jy + (rand() - 0.5) * r * 1.2;
      s += '<path d="M' + jx.toFixed(1) + " " + jy.toFixed(1) + " Q" + ((jx + ex2) / 2).toFixed(1) + " " + (jy - r * 0.5).toFixed(1) + " " +
        ex2.toFixed(1) + " " + ey2.toFixed(1) + '" stroke="#F3E7D3" stroke-width="1.4" fill="none" opacity=".9"/>';
      for (var v = 0; v < villas; v++) {
        var t = (v + 1) / (villas + 1);
        var qx = (1 - t) * (1 - t) * jx + 2 * (1 - t) * t * (jx + ex2) / 2 + t * t * ex2;
        var qy = (1 - t) * (1 - t) * jy + 2 * (1 - t) * t * (jy - r * 0.5) + t * t * ey2;
        var off = v % 2 ? 4.5 : -4.5;
        s += '<rect x="' + (qx - 2.6).toFixed(1) + '" y="' + (qy + off - 2.2).toFixed(1) + '" width="5.2" height="4.4" rx="1" fill="#E9D6B4" stroke="#B88E5D" stroke-width=".5"/>';
      }
    }

    // 拖尾沙洲
    if (isl.trailing) {
      var ta = rot + (rand() > 0.5 ? 0 : Math.PI);
      var tx = cx + Math.cos(ta) * r * ex * 1.15, ty = cy + Math.sin(ta) * r * 1.15;
      s += '<ellipse cx="' + tx.toFixed(1) + '" cy="' + ty.toFixed(1) + '" rx="' + (r * 0.75).toFixed(1) + '" ry="' + (r * 0.16).toFixed(1) +
        '" transform="rotate(' + (ta * 180 / Math.PI).toFixed(0) + " " + tx.toFixed(1) + " " + ty.toFixed(1) + ')" fill="' + (SAND[isl.beach] || SAND.B) + '" opacity=".95"/>';
    }
    // 沙滩与林地
    s += '<path d="' + f(cx, cy, r * 1.08, ex, rot, 0.22) + '" fill="' + (SAND[isl.beach] || SAND.B) + '"/>';
    s += '<path d="' + f(cx, cy, r * 0.82, ex, rot, 0.25) + '" fill="' + GREEN[0] + '"/>';
    for (var c = 0; c < 10 + size * 8; c++) {
      var ca = rand() * Math.PI * 2, cr = rand() * r * 0.62;
      var px = cx + Math.cos(ca) * cr * ex * Math.cos(rot) - Math.sin(ca) * cr * Math.sin(rot);
      var py = cy + Math.cos(ca) * cr * ex * Math.sin(rot) + Math.sin(ca) * cr * Math.cos(rot);
      s += '<circle cx="' + px.toFixed(1) + '" cy="' + py.toFixed(1) + '" r="' + (2 + rand() * 3).toFixed(1) + '" fill="' + GREEN[1 + (c % 2)] + '" opacity=".85"/>';
    }
    s += '<rect width="' + W + '" height="' + H + '" fill="url(#' + id + 's)"/></svg>';
    return s;
  };

  /* 首屏环礁：一圈小岛围出潟湖 */
  MI.atollSVG = function () {
    var rand = rng(2026), W = 800, H = 560, cx = 560, cy = 290;
    var f = shape(rand, 22);
    var s = '<svg class="atoll" viewBox="0 0 ' + W + " " + H + '" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs>' +
      '<radialGradient id="aw" cx="55%" cy="50%" r="70%"><stop offset="0" stop-color="#16849E"/><stop offset=".6" stop-color="#0A5578"/><stop offset="1" stop-color="#062F4A"/></radialGradient>' +
      '<radialGradient id="al" cx="50%" cy="50%" r="55%"><stop offset="0" stop-color="#3FC2C6"/><stop offset=".75" stop-color="#6FD9D4"/><stop offset="1" stop-color="#A9EEE3"/></radialGradient>' +
      '<filter id="ab" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="9"/></filter></defs>' +
      '<rect width="' + W + '" height="' + H + '" fill="url(#aw)"/>' +
      '<path d="' + f(cx, cy, 230, 1.35, -0.25, 0.18) + '" fill="#8BE6E4" opacity=".55" filter="url(#ab)"/>' +
      '<path d="' + f(cx, cy, 205, 1.35, -0.25, 0.16) + '" fill="url(#al)"/>' +
      '<path d="' + f(cx, cy, 168, 1.33, -0.25, 0.14) + '" fill="#2BA9B6" opacity=".55"/>';
    for (var k = 0; k < 18; k++) {
      var a = k / 18 * Math.PI * 2 + rand() * 0.2, rr = 190 + rand() * 12;
      var x0 = Math.cos(a) * rr * 1.35, y0 = Math.sin(a) * rr;
      var x = cx + x0 * Math.cos(-0.25) - y0 * Math.sin(-0.25), y = cy + x0 * Math.sin(-0.25) + y0 * Math.cos(-0.25);
      var g = shape(rand, 9), r = 6 + rand() * 10, e = 1 + rand() * 1.4, ro = a + Math.PI / 2;
      s += '<path d="' + g(x, y, r * 1.5, e, ro, 0.3) + '" fill="#C8F3EC" opacity=".7"/>' +
        '<path d="' + g(x, y, r, e, ro, 0.25) + '" fill="#FBF6EA"/>' +
        (r > 9 ? '<path d="' + g(x, y, r * 0.72, e, ro, 0.25) + '" fill="#2E7A57"/>' : "");
    }
    return s + "</svg>";
  };
})(typeof window !== "undefined" ? window : globalThis);
