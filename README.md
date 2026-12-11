# 马代选岛

独立的马尔代夫选岛工具。纯静态网站，不需要构建，双击 `index.html` 就能打开。

在线访问：<https://zhouxiaochenjohnny-coder.github.io/maldivesislands/>（推送到 master 且测试通过后自动发布）

## 功能

- **智能选岛**：5 步问卷（同行人、每人预算、偏好、落地时间、晕船），给出前 6 座岛，附推荐理由和风险提示。
- **全部度假岛**：177 家度假村。可按每人价、星级、上岛交通、餐标、浮潜、沙滩、设施、环礁、酒店集团筛选，并支持排序。
- **岛屿对比**：最多 3 座并排对比。
- **选岛知识**：6 张卡片，每张配大白话、案例和"反过来看"。
- **俯瞰插画**：每座岛的插画都由数据自动生成。岛的大小对应岛屿规模，沙色对应沙滩等级，珊瑚礁带对应浮潜评级，栈桥和水屋对应水屋数量。插画是示意图，不是实景。

## 目录

| 路径 | 作用 |
| --- | --- |
| `index.html` | 页面结构 |
| `css/style.css` | 视觉系统：遵循 Apple HIG，页边距 1.5cm，支持深色模式 |
| `js/data.js` | 岛屿数据，由脚本生成，不要手改 |
| `js/config.js` | 文案、问卷、筛选项、选岛知识 |
| `js/scoring.js` | 派生字段与匹配打分（纯函数） |
| `js/art.js` | 俯瞰插画生成 |
| `js/ui.js` | 卡片、详情、对比表等组件 |
| `js/app.js` | 状态与事件；动态加载数据 |
| `types/globals.d.ts` | 数据和全局对象的类型，只供类型检查 |
| `scripts/` | 抓取与数据生成脚本 |
| `tests/scoring.test.js` | 推荐算法测试 |
| `tests/e2e.js` | 15 个用户场景的端到端测试 |
| `.github/workflows/ci.yml` | 持续集成与 GitHub Pages 发布 |

## 架构

- **不用框架，也不用构建步骤。**做法对照 [morris/vanilla-todo](https://github.com/morris/vanilla-todo)：只用标准 Web 技术，运行时不依赖第三方库。
- **脚本是普通 `<script>`，不是 ES 模块。**这样双击 `index.html`（file://）也能打开；代价是各文件共用全局对象 `MI`，加载顺序固定为 config → scoring → art → ui → app。
- **数据延迟加载。**`data.js`（约 210KB）由 `app.js` 动态插入：问卷、首屏和指南先可用，数据到了再填充列表。加载失败时页面给出提示，不会白屏。
- **插画在后台线程渲染。**`art.js` 把渲染核心放进 Web Worker（OffscreenCanvas），主线程只贴图。浏览器不支持时自动回退到主线程，每帧画一张。
- **列表分页只追加。**“再看更多”只插入新的一页，不重写已有卡片。
- **类型检查不改写法。**用 JSDoc 注释加 `tsc --checkJs`，能查出数据字段写错、类型不对等问题，代码仍是普通 JavaScript。

## 更新数据

```bash
scripts/fetch_mcdu.sh /tmp/mcdu                 # 抓取列表页和详情页，每页间隔 1.5 秒
python3 scripts/build_data.py /tmp/mcdu 2026-12-11   # 生成 js/data.js，第二个参数是抓取日期
```

数据更新需要人工运行，并且建议先取得来源网站授权，再考虑改成定时自动抓取。

## 检查与测试

```bash
npm ci                 # 只安装测试工具：Playwright 和 TypeScript
npm run typecheck      # 类型检查，包括 data.js 的字段
npm test               # 推荐算法测试
npm run test:e2e       # 15 个用户场景，默认起本地 HTTP 服务，S15 另测 file://
npm run check          # 以上三项依次执行
```

GitHub Actions 在每次推送和 PR 时运行这三项。master 分支全部通过后，才会发布到 GitHub Pages。

## 数据来源与置信度

岛屿数据来自[马尔代夫研究院](https://www.mcdu.cn/IsLand)的公开页面。

| 字段 | 置信度 | 说明 |
| --- | --- | --- |
| 环礁、上岛方式、可选餐标 | 高 | 客观事实，长期稳定 |
| 星级、浮潜与沙滩评级 | 中 | 来源网站的编辑评级，马代没有官方统一标准 |
| 每人参考价 | 中 | 两人同住时的每人套餐价，有日期段，价格有时效 |
| 匹配分 | 低 | 本站算法计算，只反映偏好吻合度 |

## 本地预览

```bash
python3 -m http.server 8000
# 打开 http://localhost:8000
```

## 插画渲染

`js/art.js` 用 canvas 逐像素生成航拍风格的俯瞰图。

| 做法 | 来源 | 置信度 |
|---|---|---|
| hillshade 光照：相邻采样求坡度，亮度 = 环境光 + 方向光点积 | [mapgen4 `render.ts`](https://github.com/redblobgames/mapgen4)（Apache-2.0） | 中 |
| simplex 噪声 + fBm 叠加，种子可复现 | [simplex-noise.js](https://github.com/jwagner/simplex-noise.js)（MIT）README；算法按 Gustavson 公开实现自写 | 中 |
| 水色按深度分通道指数衰减（Beer–Lambert） | 物理常识，参数凭目测调校 | 低 |
| 岛形衰减、礁缘浪花、珊瑚斑块 | 第一性原理，参数凭目测调校 | 低 |

性能：半分辨率网格算噪声后双线性放大；噪声表和水色查找表预计算；进入视口 600px 内才绘制；渲染在 Web Worker 里进行。
实测（无头 Chromium，本容器）：单张约 25 毫秒；滑完 177 张时主线程最长阻塞约 55 毫秒。
