/* 俯瞰岛屿插画：按岛屿数据逐像素渲染的航拍风格画面。
 *
 * 做法（来源见 README「插画渲染」）：
 * - 海岸线：域扭曲的 fBm simplex 噪声扰动到岛心的距离，得到自然的分形海岸。
 * - 水色：按水深做分通道指数衰减，红光衰减最快，所以浅水偏青、深水偏蓝。
 * - 树冠：用相邻采样的高差算法线，做 hillshade 光照（参考 mapgen4 render.ts）。
 * - 礁缘：坡度陡处叠加破碎的浪花白线；礁带和潟湖里按浮潜评级铺珊瑚斑块。
 * - 性能：先在半分辨率网格上算噪声，再双线性放大；滚动到视口附近才绘制。
 *   渲染放在 Web Worker（OffscreenCanvas）里，主线程只贴图；不支持时回退到主线程逐帧绘制。
 *
 * 数据映射：岛屿规模 → 岛的大小与长宽比；沙滩等级 → 沙色；浮潜评级 → 珊瑚密度与对比度；
 * 水屋数量 → 栈桥与水屋个数；拖尾沙滩 → 沙洲。画面是示意图，不是实景。
 */
(function (root) {
  "use strict";
  var MI = root.MI = root.MI || /** @type {MINamespace} */ ({});

  /* ---------- 渲染核心 ----------
   * 纯计算，不碰页面。主线程和 Worker 共用同一份代码：
   * Worker 的源码由 artCore.toString() 拼成，所以这里不能引用外层变量。
   * @param {(W: number, H: number) => any} newCanvas 创建画布（主线程用 <canvas>，Worker 用 OffscreenCanvas）
   */
  function artCore(newCanvas) {
    /* ---------- 随机数与噪声 ---------- */
    function rng(seed) {
      var s = (seed * 2654435761) >>> 0 || 1;
      return function () { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
    }

    /* 2D simplex 噪声（Gustavson 算法），返回 -1..1 */
    function makeNoise(seed) {
      var rand = rng(seed), p = new Uint8Array(256), perm = new Uint8Array(512), i;
      for (i = 0; i < 256; i++) p[i] = i;
      for (i = 255; i > 0; i--) { var j = Math.floor(rand() * (i + 1)), t = p[i]; p[i] = p[j]; p[j] = t; }
      for (i = 0; i < 512; i++) perm[i] = p[i & 255];
      var GX = [1, -1, 1, -1, 1, -1, 0, 0], GY = [1, 1, -1, -1, 0, 0, 1, -1];
      var F2 = 0.5 * (Math.sqrt(3) - 1), G2 = (3 - Math.sqrt(3)) / 6;
      return function (x, y) {
        var s = (x + y) * F2, ix = Math.floor(x + s), iy = Math.floor(y + s);
        var t0 = (ix + iy) * G2, x0 = x - ix + t0, y0 = y - iy + t0;
        var i1 = x0 > y0 ? 1 : 0, j1 = 1 - i1;
        var x1 = x0 - i1 + G2, y1 = y0 - j1 + G2, x2 = x0 - 1 + 2 * G2, y2 = y0 - 1 + 2 * G2;
        var ii = ix & 255, jj = iy & 255, n = 0, g, tt;
        tt = 0.5 - x0 * x0 - y0 * y0;
        if (tt > 0) { g = perm[ii + perm[jj]] & 7; tt *= tt; n += tt * tt * (GX[g] * x0 + GY[g] * y0); }
        tt = 0.5 - x1 * x1 - y1 * y1;
        if (tt > 0) { g = perm[ii + i1 + perm[jj + j1]] & 7; tt *= tt; n += tt * tt * (GX[g] * x1 + GY[g] * y1); }
        tt = 0.5 - x2 * x2 - y2 * y2;
        if (tt > 0) { g = perm[ii + 1 + perm[jj + 1]] & 7; tt *= tt; n += tt * tt * (GX[g] * x2 + GY[g] * y2); }
        return 70 * n;
      };
    }
    function fbm(noise, x, y, oct) {
      var sum = 0, amp = 0.5, f = 1, norm = 0;
      for (var o = 0; o < oct; o++) { sum += amp * noise(x * f, y * f); norm += amp; amp *= 0.5; f *= 2.03; }
      return sum / norm;
    }
    /* 256×256 平铺噪声表：逐像素的细节噪声改为查表 */
    var FINE = null;
    function fineTable() {
      if (FINE) return FINE;
      var nz = makeNoise(4242), t = new Float32Array(65536);
      for (var y = 0; y < 256; y++) for (var x = 0; x < 256; x++) t[y * 256 + x] = 0.7 * nz(x * 0.16, y * 0.16) + 0.3 * nz(x * 0.4 + 50, y * 0.4);
      return (FINE = t);
    }
    function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
    function smooth(a, b, v) { var t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
    function mix(a, b, t) { return a + (b - a) * t; }

    /* ---------- 调色 ---------- */
    var SAND = { A: [248, 242, 226], B: [238, 225, 196], C: [224, 206, 168] };
    var DEEP = [8, 52, 92];                  // 深海
    var ABSORB = [3.4, 1.05, 0.62];          // 每通道衰减系数：红 > 绿 > 蓝
    var SCATTER = [14, 118, 150];            // 水体自身的散射色
    var LAGOON_BOTTOM = [246, 240, 222];
    var CORAL = [[112, 116, 84], [150, 128, 92], [84, 108, 96]];
    var LEAF_DARK = [24, 74, 46], LEAF_LIGHT = [92, 150, 82];

    /* 水深 depth（约 0–3）+ 底色 → 看到的颜色 */
    function water(bottom, depth, out) {
      for (var c = 0; c < 3; c++) {
        var k = Math.exp(-ABSORB[c] * depth);
        var body = mix(SCATTER[c], DEEP[c], clamp(depth / 2.2, 0, 1));
        out[c] = bottom[c] * k + body * (1 - k);
      }
      return out;
    }

    /* 水色查找表：底色 × 256 级水深 */
    function waterLUT(bottom) {
      var lut = new Float32Array(256 * 3), c = [0, 0, 0];
      for (var i = 0; i < 256; i++) { water(bottom, i / 255 * 3, c); lut[i * 3] = c[0]; lut[i * 3 + 1] = c[1]; lut[i * 3 + 2] = c[2]; }
      return lut;
    }
    var LUT_SAND = null, LUT_CORAL = null;

    /* ---------- 单岛渲染 ---------- */
    function sizeIndex(isl) { return isl.size === "小型" ? 0 : isl.size === "大型" ? 2 : 1; }

    function renderIsland(isl, W, H) {
      var rand = rng(isl.id * 97 + 13), noise = makeNoise(isl.id * 31 + 7), noise2 = makeNoise(isl.id * 17 + 3);
      var si = sizeIndex(isl), sc = H / 180;
      var r = ([26, 31, 33][si] + rand() * 4) * sc;          // 岛的短半轴（像素）
      var ex = [1.1, 1.35, 2.0][si] + rand() * [0.3, 0.45, 0.6][si];
      var rot = (rand() - 0.5) * 1.1, cs = Math.cos(rot), sn = Math.sin(rot);
      var cx = W * (0.5 + (rand() - 0.5) * 0.08), cy = H * (0.52 + (rand() - 0.5) * 0.06);
      var lag = [0.8, 0.6, 0.34][si] + rand() * 0.2;      // 潟湖宽度，按岛半径计
      var exR = 1 + (ex - 1) * 0.75;                          // 礁盘比岛更圆
      var sandW = { A: 0.2, B: 0.15, C: 0.12 }[isl.beach] || 0.15;
      var sand = SAND[isl.beach] || SAND.B;
      var reef = isl.reef || 2;
      var spitSide = rand() > 0.5 ? 1 : -1;

      /* 1. 半分辨率网格：海岸距离、礁盘距离、树冠高度 */
      var gw = Math.ceil(W / 2) + 2, gh = Math.ceil(H / 2) + 2;
      var D = new Float32Array(gw * gh), R = new Float32Array(gw * gh), C = new Float32Array(gw * gh), K = new Float32Array(gw * gh);
      for (var gy = 0; gy < gh; gy++) {
        for (var gx = 0; gx < gw; gx++) {
          var px = gx * 2 - cx, py = gy * 2 - cy;
          var u = (px * cs + py * sn) / r, v = (-px * sn + py * cs) / r;
          var wx = fbm(noise2, u * 0.9 + 3.1, v * 0.9 + 7.7, 2), wy = fbm(noise2, u * 0.9 + 11.3, v * 0.9 + 1.9, 2);
          var n = fbm(noise, u * 1.1 + wx * 0.9, v * 1.1 + wy * 0.9, 4);
          var d = Math.sqrt((u / ex) * (u / ex) + v * v) + 0.3 * n;
          if (isl.trailing) {                                 // 沿长轴伸出的拖尾沙洲
            var su = u * spitSide / ex;
            if (su > 0.6) {
              var w = 0.2 * (1 - (su - 0.6) / 1.1);
              if (w > 0) {
                var ds = Math.abs(v + 0.12 * n) / w;
                d = Math.min(d, 1 - sandW * 0.55 + Math.max(0, ds - 1) * 0.35);
              }
            }
          }
          var ru = u / (ex * exR * (1 + lag)), rv = v / (1 + lag * 1.1);
          var dr = Math.sqrt(ru * ru + rv * rv) + 0.12 * n + 0.05 * wx;
          var idx = gy * gw + gx;
          D[idx] = d; R[idx] = dr;
          C[idx] = fbm(noise2, u * 3.2, v * 3.2, 3);
          K[idx] = fbm(noise2, gx * 0.16 / sc + 40, gy * 0.16 / sc + 40, 3);
        }
      }
      /** @returns {number} */
    function sample(A, x, y) {
        var fx = x / 2, fy = y / 2, x0 = fx | 0, y0 = fy | 0, tx = fx - x0, ty = fy - y0, i = y0 * gw + x0;
        return mix(mix(A[i], A[i + 1], tx), mix(A[i + gw], A[i + gw + 1], tx), ty);
      }

      /* 2. 全分辨率着色 */
      var cv = newCanvas(W, H);
      var ctx = cv.getContext("2d"), img = ctx.createImageData(W, H), px8 = img.data;
      var col = [0, 0, 0], bottom = [0, 0, 0];
      var LX = -0.6, LY = -0.7, LZ = 0.4, ln = Math.sqrt(LX * LX + LY * LY + LZ * LZ); LX /= ln; LY /= ln; LZ /= ln;
      var coralTh = 0.62 - reef * 0.07;
      var FT = fineTable(), off = (isl.id * 37) & 255;
      if (!LUT_SAND) { LUT_SAND = waterLUT(LAGOON_BOTTOM); LUT_CORAL = [waterLUT(CORAL[0]), waterLUT(CORAL[1]), waterLUT(CORAL[2])]; }
      var fs = 2 / sc;
      for (var y = 0; y < H; y++) {
        for (var x = 0; x < W; x++) {
          var d = sample(D, x, y), dr = sample(R, x, y);
          var fine = FT[((((y * fs) | 0) + off) & 255) * 256 + ((((x * fs) | 0) + off) & 255)];
          if (d < 1 - sandW) {
            // 树冠：hillshade
            var c0 = sample(C, x, y), ce = sample(C, x + 2, y), cn = sample(C, x, y + 2);
            var nx = (c0 - ce) * 6, ny = (c0 - cn) * 6, nz = 1, nl = Math.sqrt(nx * nx + ny * ny + 1);
            var light = 0.55 + 0.75 * Math.max(0, (nx * LX + ny * LY + nz * LZ) / nl);
            var tone = clamp(0.5 + c0 * 0.9 + fine * 0.18, 0, 1);
            var edge = smooth(1 - sandW - 0.05, 1 - sandW, d);   // 林缘更亮
            for (var k = 0; k < 3; k++) col[k] = mix(LEAF_DARK[k], LEAF_LIGHT[k], tone) * light * (1 + edge * 0.15);
          } else if (d < 1) {
            // 沙滩：林下阴影 + 近水湿沙
            var shade = 1 - 0.28 * (1 - smooth(1 - sandW, 1 - sandW + 0.06, d));
            var wet = smooth(0.94, 1, d);
            for (k = 0; k < 3; k++) col[k] = sand[k] * shade * (1 - 0.06 * wet) + fine * 4;
          } else {
            // 水体：深度由离岸距离与礁盘决定
            var s = d - 1, depth, coralAmt = 0;
            if (dr < 1) {
              depth = 0.04 + Math.min(0.5, s * 0.55) + 0.05 * fine;
              var crest = smooth(0.78, 0.98, dr);                // 礁顶：变浅且多珊瑚
              depth = mix(depth, 0.12, crest);
              var cn2 = sample(K, x, y) + fine * 0.22;
              coralAmt = smooth(coralTh, coralTh + 0.16, cn2 + crest * (0.25 + reef * 0.05)) * (0.18 + reef * 0.08);
            } else {
              depth = 0.45 + (dr - 1) * 3.2 + 0.06 * fine;            // 礁外陡坡：中蓝过渡到深蓝
            }
            if (coralAmt > 0) depth = Math.max(depth, 0.22 * coralAmt + depth * (1 - coralAmt));
            var di = (clamp(depth, 0, 3) / 3 * 255) | 0, L1 = LUT_SAND, L2 = LUT_CORAL[(fine > 0.2) ? 1 : (fine < -0.3 ? 2 : 0)];
            for (k = 0; k < 3; k++) col[k] = mix(L1[di * 3 + k], L2[di * 3 + k], coralAmt);
            // 浪花：礁外缘与岸线
            var foam = smooth(0.06, 0, Math.abs(dr - 1.0)) * smooth(-0.3, 0.6, fine + 0.3) * 0.85 +
                       smooth(0.035, 0, s) * 0.6;
            for (k = 0; k < 3; k++) col[k] = mix(col[k], 252, clamp(foam, 0, 0.9));
          }
          var o = (y * W + x) * 4;
          px8[o] = col[0]; px8[o + 1] = col[1]; px8[o + 2] = col[2]; px8[o + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);

      /* 3. 水屋与栈桥 */
      var villas = isl.waterVillas ? Math.max(3, Math.min(22, Math.round(isl.waterVillas / 9))) : 0;
      if (villas) {
        var arms = isl.waterVillas >= 80 ? 2 : 1;
        for (var a = 0; a < arms; a++) {
          var ang = (spitSide > 0 ? Math.PI : 0) + (a === 0 ? 0.55 : -0.55) * (arms > 1 ? 1 : 0.6) + (rand() - 0.5) * 0.4;
          drawJetty(ctx, ang, Math.ceil(villas / arms));
        }
      }
      function toPx(u, v) { u *= r; v *= r; return [cx + u * cs - v * sn, cy + u * sn + v * cs]; }
      function drawJetty(ctx, ang, n) {
        // 从岸边出发，沿弧线伸向潟湖，长度止于礁顶之前
        var t0 = 0, p0, len = 0;
        for (var t = 0.4; t < 4; t += 0.02) {
          var q = toPx(Math.cos(ang) * t * ex, Math.sin(ang) * t);
          if (q[0] < 1 || q[1] < 1 || q[0] > W - 2 || q[1] > H - 2) break;
          var dd = sample(D, q[0], q[1]), rr = sample(R, q[0], q[1]);
          if (!t0 && dd > 1) { t0 = t; p0 = q; }
          if (t0 && rr > 0.82) { len = t - t0; break; }
        }
        if (!t0 || len < 0.25) return;
        var bend = (rand() - 0.5) * 0.9, pts = [];
        for (var k = 0; k <= 24; k++) {
          var f = k / 24, tt = t0 + f * len, aa = ang + bend * f * f;
          pts.push(toPx(Math.cos(aa) * tt * ex, Math.sin(aa) * tt));
        }
        var lw = Math.max(1, 1.1 * sc);
        ctx.lineCap = "round";
        ctx.strokeStyle = "rgba(0,40,60,0.25)"; ctx.lineWidth = lw; strokePts(pts, 0.8 * sc, 0.8 * sc);
        ctx.strokeStyle = "#EFE5D2"; ctx.lineWidth = lw; strokePts(pts, 0, 0);
        var vw = 3.6 * sc, vh = 4.6 * sc;
        for (var m = 0; m < n; m++) {
          var f2 = 0.25 + 0.75 * (m + 0.5) / n, kk = Math.min(23, Math.floor(f2 * 24));
          var pA = pts[kk], pB = pts[kk + 1], dx = pB[0] - pA[0], dy = pB[1] - pA[1], dl = Math.sqrt(dx * dx + dy * dy) || 1;
          var side = m % 2 ? 1 : -1, off = 3.4 * sc * side;
          var vx = pA[0] - dy / dl * off, vy = pA[1] + dx / dl * off;
          ctx.save(); ctx.translate(vx, vy); ctx.rotate(Math.atan2(dy, dx));
          ctx.fillStyle = "rgba(0,35,55,0.28)"; ctx.fillRect(-vw / 2 + 0.9 * sc, -vh / 2 + 0.9 * sc, vw, vh);
          ctx.fillStyle = "#B8946A"; ctx.fillRect(-vw / 2, -vh / 2, vw, vh);
          ctx.fillStyle = "#E3CCA4"; ctx.fillRect(-vw / 2, -vh / 2, vw, vh / 2);
          ctx.restore();
        }
      }
      function strokePts(pts, ox, oy) {
        ctx.beginPath(); ctx.moveTo(pts[0][0] + ox, pts[0][1] + oy);
        for (var k = 1; k < pts.length; k++) ctx.lineTo(pts[k][0] + ox, pts[k][1] + oy);
        ctx.stroke();
      }

      /* 4. 天光：左上方的柔和高光 */
      var g = ctx.createRadialGradient(W * 0.2, H * 0.1, 0, W * 0.2, H * 0.1, W * 0.8);
      g.addColorStop(0, "rgba(255,255,255,0.16)"); g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      return cv;
    }

    /* ---------- 首屏环礁 ---------- */
    function renderAtoll(W, H) {
      var noise = makeNoise(2026), noise2 = makeNoise(911);
      var cx = W * 0.64, cy = H * 0.5, a = W * 0.34, b = H * 0.4, rot = -0.22, cs = Math.cos(rot), sn = Math.sin(rot);
      var gw = Math.ceil(W / 2) + 2, gh = Math.ceil(H / 2) + 2;
      var E = new Float32Array(gw * gh), N = new Float32Array(gw * gh), P = new Float32Array(gw * gh);
      for (var gy = 0; gy < gh; gy++) for (var gx = 0; gx < gw; gx++) {
        var px = gx * 2 - cx, py = gy * 2 - cy;
        var u = (px * cs + py * sn) / a, v = (-px * sn + py * cs) / b;
        var wx = fbm(noise2, u * 2 + 4.1, v * 2 + 1.3, 3), wy = fbm(noise2, u * 2 + 8.7, v * 2 + 6.1, 3);
        var i = gy * gw + gx;
        E[i] = Math.sqrt(u * u + v * v) + 0.07 * fbm(noise, u * 3 + wx, v * 3 + wy, 5);
        N[i] = fbm(noise, u * 9 + 20, v * 9 + 3, 4);            // 小岛分布
        P[i] = fbm(noise2, u * 5 + 2, v * 5 + 9, 4);            // 潟湖里的礁盘
      }
      /** @returns {number} */
    function sample(A, x, y) {
        var fx = x / 2, fy = y / 2, x0 = fx | 0, y0 = fy | 0, tx = fx - x0, ty = fy - y0, i = y0 * gw + x0;
        return mix(mix(A[i], A[i + 1], tx), mix(A[i + gw], A[i + gw + 1], tx), ty);
      }
      var cv = newCanvas(W, H);
      var ctx = cv.getContext("2d"), img = ctx.createImageData(W, H), d8 = img.data, col = [0, 0, 0], bottom = [0, 0, 0], FT = fineTable();
      for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) {
        var e = sample(E, x, y), n = sample(N, x, y), p = sample(P, x, y), fine = FT[((y * 0.56 | 0) & 255) * 256 + ((x * 0.56 | 0) & 255)];
        var ring = Math.abs(e - 1);
        var reefW = 0.075 + 0.03 * n;
        var land = ring < 0.038 && n > 0.04;
        if (land && ring < 0.038 - (0.3 - Math.min(0.3, n)) * 0.09) {
          var veg = ring < 0.022 && n > 0.12;
          var base = veg ? [mix(28, 80, 0.5 + fine * 0.5), mix(80, 140, 0.5 + fine * 0.5), mix(50, 78, 0.5 + fine * 0.5)] : SAND.A;
          col[0] = base[0]; col[1] = base[1]; col[2] = base[2];
        } else {
          var depth, coral = 0;
          if (ring < reefW) {                                   // 环礁礁盘
            depth = 0.12 + ring * 3 + 0.04 * fine;
            coral = smooth(0.0, 0.35, n + fine * 0.3) * 0.35;
          } else if (e < 1) {                                   // 潟湖
            depth = 1.1 + 0.35 * fbm(noise2, x * 0.01, y * 0.01, 2);
            if (p > 0.38) { depth = mix(depth, 0.18, smooth(0.38, 0.5, p)); coral = smooth(0.52, 0.66, p + fine * 0.15) * 0.55; }
          } else {                                              // 外海
            depth = 0.9 + (ring - reefW) * 6;
          }
          for (var k = 0; k < 3; k++) bottom[k] = mix(LAGOON_BOTTOM[k], CORAL[0][k], coral);
          water(bottom, clamp(depth, 0, 3), col);
          var foam = (e > 1 ? smooth(0.025, 0, Math.abs(ring - reefW)) : 0) * smooth(-0.2, 0.5, fine) * 0.8;
          for (k = 0; k < 3; k++) col[k] = mix(col[k], 250, foam);
          // 外海的细碎波纹
          if (e > 1 + reefW) for (k = 0; k < 3; k++) col[k] *= 1 + fine * 0.04;
        }
        var o = (y * W + x) * 4;
        d8[o] = col[0]; d8[o + 1] = col[1]; d8[o + 2] = col[2]; d8[o + 3] = 255;
      }
      ctx.putImageData(img, 0, 0);
      return cv;
    }

    return { island: renderIsland, atoll: renderAtoll };
  }

  /* ---------- Worker：在后台线程渲染，结果以 ImageBitmap 传回 ---------- */
  function workerMain() {
    // @ts-ignore 运行在 Worker 里，artCore 与本函数拼在同一段源码中
    var core = artCore(function (W, H) { return new OffscreenCanvas(W, H); });
    self.onmessage = function (e) {
      var m = e.data;
      try {
        var cv = m.type === "atoll" ? core.atoll(m.W, m.H) : core.island(m.isl, m.W, m.H);
        var bmp = cv.transferToImageBitmap();
        // @ts-ignore Worker 版 postMessage 的第二个参数是可转移对象列表
        self.postMessage({ id: m.id, bmp: bmp }, [bmp]);
      } catch (err) {
        self.postMessage({ id: m.id, error: String(err && err.message || err) });
      }
    };
  }

  var main = artCore(function (W, H) { var c = document.createElement("canvas"); c.width = W; c.height = H; return c; });
  var workers = [], pending = {}, seq = 0, turn = 0;

  function startWorkers() {
    if (typeof Worker === "undefined" || typeof OffscreenCanvas === "undefined" || typeof Blob === "undefined" ||
        typeof URL === "undefined" || !URL.createObjectURL) return;
    try {
      // 用 Blob 生成 Worker：不需要单独的脚本文件，双击打开（file://）也能用
      var src = artCore.toString() + "\n(" + workerMain.toString() + ")();";
      var url = URL.createObjectURL(new Blob([src], { type: "text/javascript" }));
      var n = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 2) - 1));
      for (var i = 0; i < n; i++) {
        var w = new Worker(url);
        w.onmessage = onResult;
        w.onerror = function () { fallBack("worker error"); };
        workers.push(w);
      }
    } catch (e) { workers = []; }
  }

  function renderNow(job) { return job.type === "atoll" ? main.atoll(job.W, job.H) : main.island(job.isl, job.W, job.H); }

  /* Worker 出错：停用全部 Worker，未完成的任务改到主线程 */
  function fallBack(reason) {
    if (!workers.length) return;
    workers.forEach(function (w) { w.terminate(); });
    workers = [];
    MI.artFallbackReason = reason;
    Object.keys(pending).forEach(function (k) { var p = pending[k]; delete pending[k]; queueMain(p.job, p.resolve); });
  }
  function onResult(e) {
    var m = e.data, p = pending[m.id];
    if (!p) return;
    delete pending[m.id];
    if (m.error) { fallBack(m.error); queueMain(p.job, p.resolve); } else p.resolve(m.bmp);
  }

  /* 主线程回退：每帧最多画一张，避免一次堵住主线程 */
  var mainQueue = [], pumping = false;
  function queueMain(job, resolve) {
    mainQueue.push({ job: job, resolve: resolve });
    if (!pumping) { pumping = true; requestAnimationFrame(pump); }
  }
  function pump() {
    var t = mainQueue.shift();
    if (t) t.resolve(renderNow(t.job));
    if (mainQueue.length) requestAnimationFrame(pump); else pumping = false;
  }

  /** 渲染一张图，返回 Promise<可 drawImage 的图像> */
  function render(job) {
    return new Promise(function (resolve) {
      if (!workers.length) return queueMain(job, resolve);
      job.id = ++seq;
      pending[job.id] = { job: job, resolve: resolve };
      workers[turn++ % workers.length].postMessage(job);
    });
  }

  /* ---------- 对外接口：占位 + 懒绘制 + 缓存 ---------- */
  var SIZES = { card: [480, 270], detail: [720, 315], thumb: [480, 270] };
  var cache = {}, cacheKeys = [], CACHE_MAX = 60;     // 只留最近 60 张，避免 177 张位图常驻内存

  MI.islandArt = function (isl, kind) {
    var s = SIZES[kind || "card"];
    return '<canvas class="art" data-art="' + isl.id + '" data-kind="' + (kind || "card") + '" width="' + s[0] + '" height="' + s[1] +
      '" role="img" aria-label="' + MI.esc(isl.zh || "") + '俯瞰示意图"></canvas>';
  };

  /** 只把渲染需要的字段传给 Worker */
  function pick(isl) {
    return { id: isl.id, size: isl.size, beach: isl.beach, reef: isl.reef, trailing: isl.trailing, waterVillas: isl.waterVillas };
  }

  function paint(cv) {
    if (cv.dataset.painted) return;
    cv.dataset.painted = "1";
    var id = Number(cv.dataset.art), kind = cv.dataset.kind, s = SIZES[kind], key = id + ":" + kind;
    var isl = (root.ISLANDS || []).filter(function (i) { return i.id === id; })[0];
    if (!isl) return;
    if (!cache[key]) {
      cache[key] = render({ type: "island", isl: pick(isl), W: s[0], H: s[1] });
      cacheKeys.push(key);
      if (cacheKeys.length > CACHE_MAX) delete cache[cacheKeys.shift()];
    }
    cache[key].then(function (img) { cv.getContext("2d").drawImage(img, 0, 0); cv.dataset.drawn = "1"; });
  }

  var io = typeof IntersectionObserver !== "undefined" ? new IntersectionObserver(function (entries) {
    entries.forEach(function (e) { if (e.isIntersecting) { io.unobserve(e.target); paint(e.target); } });
  }, { rootMargin: "600px 0px" }) : null;

  /** 在 scope 内找到未绘制的画布；lazy 为 false 时立即绘制 */
  MI.paintArt = function (scope, lazy) {
    var list = (scope || document).querySelectorAll("canvas.art:not([data-painted])");
    Array.prototype.forEach.call(list, function (cv) { if (io && lazy !== false) io.observe(cv); else paint(cv); });
  };

  /** 首屏环礁：按容器宽高比出图，避免 object-fit 裁切放大导致像素感；宽度封顶 1200 控制耗时 */
  MI.atollArt = function (el) {
    var w = el.clientWidth || 1280, h = el.clientHeight || 640;
    var W = Math.min(1200, Math.round(w * Math.min(window.devicePixelRatio || 1, 1.5))), H = Math.round(W * h / w);
    var cv = document.createElement("canvas");
    cv.width = W; cv.height = H;
    cv.className = "atoll";
    cv.setAttribute("aria-hidden", "true");
    el.innerHTML = "";
    el.appendChild(cv);
    return render({ type: "atoll", W: W, H: H }).then(function (img) { cv.getContext("2d").drawImage(img, 0, 0); cv.dataset.drawn = "1"; });
  };

  /** 当前渲染方式：worker 或 main（测试和排查用） */
  MI.artMode = function () { return workers.length ? "worker" : "main"; };
  MI._render = { island: main.island, atoll: main.atoll };

  startWorkers();
})(typeof window !== "undefined" ? window : globalThis);
